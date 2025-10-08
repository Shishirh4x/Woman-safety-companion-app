/* =========================================================
   Women Safety Companion - app.js (Starter Integration)
   Author: Parth + Assistant
   Notes:
   - Zero HTML changes except adding IDs to feature cards (see STEP 1 in chat)
   - Uses Leaflet (CDN) for map + OSRM public API for routing (demo only)
   - Stores emergency contacts in localStorage; optional Firebase hooks included
   ========================================================= */

(() => {
  "use strict";
 
  // ---------- GLOBAL STATE ----------
  const state = {
    user: null,
    position: null, // { lat, lon }
    map: null,
    mapModal: null,
    mapLayerGroup: null,
    routeLayer: null,
    contacts: [], // [{name, phone}]
    followedWards: [], // guardian follows these userIds (optional)
    firebaseEnabled: false,
  };

  // ---------- UTILITIES ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function toast(msg, type = "info") {
    let t = document.createElement("div");
    t.className = `fixed top-4 right-4 z-[99999] rounded-lg px-4 py-3 shadow-lg
      ${
        type === "success"
          ? "bg-green-600 text-white"
          : type === "error"
          ? "bg-red-600 text-white"
          : "bg-gray-900 text-white"
      }`;
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => {
      t.remove();
    }, 3000);
  }

  const haversineKm = (a, b) => {
    const toRad = (d) => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const x =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  };

  function handleLogin() {
    let email = document.getElementById("loginEmail").value;
    let pass = document.getElementById("loginPassword").value;

    let user = JSON.parse(localStorage.getItem("guardianUser"));

    if (user && user.email === email && user.pass === pass) {
      alert("Login Successful!");
      window.location.href = "guardian-dashboard.html";
    } else {
      alert("Invalid Credentials");
    }
  }

  function handleRegister() {
    let email = document.getElementById("registerEmail").value;
    let pass = document.getElementById("registerPassword").value;

    localStorage.setItem("guardianUser", JSON.stringify({ email, pass }));
    alert("Registered Successfully!");
  }

  function saveContacts() {
    localStorage.setItem("emergencyContacts", JSON.stringify(state.contacts));
  }
  function loadContacts() {
    try {
      state.contacts = JSON.parse(
        localStorage.getItem("emergencyContacts") || "[]"
      );
    } catch {
      state.contacts = [];
    }
  }

  // ---------- GEOLOCATION ----------
  async function getCurrentPosition() {
    if (!("geolocation" in navigator)) {
      toast("Geolocation not supported on this device", "error");
      throw new Error("no geolocation");
    }
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude: lat, longitude: lon } = pos.coords;
          state.position = { lat, lon };
          resolve(state.position);
        },
        (err) => {
          toast("Location permission denied. Please allow location.", "error");
          reject(err);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    });
  }

  // ---------- MAP MODAL + LEAFLET ----------
  function ensureMapModal() {
    if (state.mapModal) return;

    // Modal DOM
    const modal = document.createElement("div");
    modal.id = "map-modal";
    modal.className =
      "fixed inset-0 bg-black/60 flex items-center justify-center z-[9999]";
    modal.innerHTML = `
      <div class="bg-white w-[95vw] max-w-5xl rounded-2xl shadow-2xl overflow-hidden">
        <div class="flex items-center justify-between px-4 py-3 border-b">
          <h3 class="font-semibold text-lg">Map</h3>
          <button id="map-close" class="px-3 py-1 rounded bg-gray-100 hover:bg-gray-200">Close</button>
        </div>
        <div id="map" style="height: 70vh; width: 100%;"></div>
        <div class="p-4 border-t flex flex-wrap gap-2">
          <button id="btn-set-dest" class="px-4 py-2 rounded bg-pink-600 text-white">Pick destination on map</button>
          <button id="btn-clear-route" class="px-4 py-2 rounded bg-gray-100">Clear</button>
          <span id="route-stats" class="ml-auto text-sm text-gray-600"></span>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    state.mapModal = modal;

    // Close handler
    $("#map-close", modal).addEventListener("click", () => {
      modal.style.display = "none";
    });

    // Init Leaflet
    // Expect leaflet to be loaded via CDN
    const map = L.map("map", {
      zoomControl: true,
      attributionControl: true,
    }).setView([20.5937, 78.9629], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);

    state.map = map;
    state.mapLayerGroup = L.layerGroup().addTo(map);
  }

  function showMapModal() {
    ensureMapModal();
    state.mapModal.style.display = "flex";
    setTimeout(() => state.map.invalidateSize(), 50);
  }

  function clearRoute() {
    state.mapLayerGroup.clearLayers();
    if (state.routeLayer) {
      state.map.removeLayer(state.routeLayer);
      state.routeLayer = null;
    }
    $("#route-stats") && ($("#route-stats").textContent = "");
  }

  async function centerOnUser() {
    try {
      const p = state.position || (await getCurrentPosition());
      state.map.setView([p.lat, p.lon], 14);
      L.marker([p.lat, p.lon], { title: "You are here" }).addTo(
        state.mapLayerGroup
      );
    } catch (e) {
      console.warn("centerOnUser", e);
    }
  }

  async function planRouteTo(dest) {
    const src = state.position || (await getCurrentPosition());
    const url = `https://router.project-osrm.org/route/v1/foot/${src.lon},${src.lat};${dest.lon},${dest.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const json = await res.json();
    if (!json.routes || !json.routes[0]) throw new Error("No route found");
    const route = json.routes[0];
    if (state.routeLayer) state.map.removeLayer(state.routeLayer);
    state.routeLayer = L.geoJSON(route.geometry, {
      style: { color: "#ef4444", weight: 5 },
    }).addTo(state.map);
    $("#route-stats").textContent = `Distance: ${(
      route.distance / 1000
    ).toFixed(2)} km • ETA: ${(route.duration / 60) | 0} min`;
    state.map.fitBounds(state.routeLayer.getBounds(), { padding: [30, 30] });
  }

  function enablePickDestination() {
    toast("Tap on the map to set destination", "info");
    const clickOnce = async (e) => {
      const dest = { lat: e.latlng.lat, lon: e.latlng.lng };
      // Show marker
      L.marker([dest.lat, dest.lon], { title: "Destination" }).addTo(
        state.mapLayerGroup
      );
      try {
        await planRouteTo(dest);
      } catch (err) {
        toast("Route service error. Try another point.", "error");
      } finally {
        state.map.off("click", clickOnce);
      }
    };
    state.map.on("click", clickOnce);
  }

  // ---------- EMERGENCY CONTACTS (localStorage) ----------
  function showContactsManager() {
    const wrapper = document.createElement("div");
    wrapper.className =
      "fixed inset-0 bg-black/50 flex items-center justify-center z-[9999]";
    wrapper.innerHTML = `
      <div class="bg-white w-[95vw] max-w-lg rounded-2xl shadow-2xl overflow-hidden">
        <div class="flex items-center justify-between px-4 py-3 border-b">
          <h3 class="font-semibold text-lg">Emergency Contacts</h3>
          <button id="cm-close" class="px-3 py-1 rounded bg-gray-100 hover:bg-gray-200">Close</button>
        </div>
        <div class="p-4 space-y-3">
          <div class="flex gap-2">
            <input id="cm-name" class="flex-1 border rounded px-3 py-2" placeholder="Name" />
            <input id="cm-phone" class="flex-1 border rounded px-3 py-2" placeholder="Phone (with country code, e.g., 91XXXXXXXXXX)" />
            <button id="cm-add" class="px-4 py-2 rounded bg-pink-600 text-white">Add</button>
          </div>
          <ul id="cm-list" class="divide-y"></ul>
          <div class="text-sm text-gray-600">Saved locally on this device. (Optional sync with Firebase later.)</div>
        </div>
      </div>
    `;
    document.body.appendChild(wrapper);

    $("#cm-close", wrapper).addEventListener("click", () => wrapper.remove());
    $("#cm-add", wrapper).addEventListener("click", () => {
      const name = $("#cm-name", wrapper).value.trim();
      const phone = $("#cm-phone", wrapper).value.trim();
      if (!name || !phone) return toast("Enter name & phone", "error");
      state.contacts.push({ name, phone });
      saveContacts();
      renderList();
      $("#cm-name", wrapper).value = "";
      $("#cm-phone", wrapper).value = "";
    });

    function renderList() {
      const ul = $("#cm-list", wrapper);
      ul.innerHTML = "";
      state.contacts.forEach((c, idx) => {
        const li = document.createElement("li");
        li.className = "py-2 flex items-center justify-between";
        li.innerHTML = `<div>
          <div class="font-medium">${c.name}</div>
          <div class="text-gray-600 text-sm">${c.phone}</div>
        </div>
        <button data-idx="${idx}" class="px-3 py-1 rounded bg-red-50 text-red-600 hover:bg-red-100">Remove</button>`;
        ul.appendChild(li);
      });
      $$("button[data-idx]", wrapper).forEach((btn) => {
        btn.addEventListener("click", (e) => {
          const i = Number(e.currentTarget.dataset.idx);
          state.contacts.splice(i, 1);
          saveContacts();
          renderList();
        });
      });
    }

    renderList();
  }

  // ---------- SOS SHARE FLOW ----------
  async function oneTapSOS() {
    try {
      const pos = await getCurrentPosition();
      const mapsLink = `https://maps.google.com/?q=${pos.lat},${pos.lon}`;
      const msg = `🚨 EMERGENCY SOS\nI need help. My live location: ${mapsLink}\nPlease contact me ASAP.`;

      // 1) Web Share API (best UX on mobile)
      if (navigator.share) {
        await navigator.share({ title: "SOS Alert", text: msg, url: mapsLink });
        toast("Shared via system share sheet", "success");
      } else if (state.contacts.length) {
        // 2) WhatsApp to each contact (opens multiple tabs)
        for (const c of state.contacts) {
          const url = `https://wa.me/${encodeURIComponent(
            c.phone
          )}?text=${encodeURIComponent(msg)}`;
          window.open(url, "_blank");
          await wait(600);
        }
        toast("WhatsApp alerts opened for your contacts", "success");
      } else {
        // 3) Generic WhatsApp share (no numbers)
        const url = `https://wa.me/?text=${encodeURIComponent(msg)}`;
        window.open(url, "_blank");
      }

      // Optional: auto-dial 112 (requires user gesture; may be blocked by browser)
      const dial = confirm("Call Emergency Helpline 112?");
      if (dial) window.location.href = "tel:112";

      // Optional: Firestore log
      if (state.firebaseEnabled && window.db) {
        const { addDoc, collection, serverTimestamp } =
          window.firebase.firestore();
        addDoc(collection(window.db, "sosLogs"), {
          uid: state.user?.uid || null,
          position: pos,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (err) {
      console.error(err);
    }
  }

  // ---------- POLICE NEARBY ----------
  async function alertNearestPolice() {
    const pos = await getCurrentPosition();
    // Easiest MVP: open Google Maps search for nearest police stations with your location
    const url = `https://www.google.com/maps/search/police/@${pos.lat},${pos.lon},15z`;
    window.open(url, "_blank");

    // (Optional) If you know a direct phone number of local police, you can auto-compose WhatsApp/SMS here like SOS.
    toast("Opened nearby police stations in Google Maps", "success");
  }

  // ---------- FAKE CALL ----------
  function startFakeCall({
    callerName = "Dad",
    callerNumber = "+91 99999 99999",
    ringSeconds = 8,
  } = {}) {
    const overlay = document.createElement("div");
    overlay.className =
      "fixed inset-0 bg-gray-900 text-white z-[9999] flex flex-col";
    overlay.innerHTML = `
      <div class="p-4 text-sm text-gray-300">Incoming call...</div>
      <div class="flex-1 flex flex-col items-center justify-center gap-4">
        <div class="w-36 h-36 rounded-full bg-gradient-to-br from-pink-500 to-purple-600 flex items-center justify-center text-5xl shadow-2xl">📞</div>
        <div class="text-3xl font-bold">${callerName}</div>
        <div class="text-gray-300">${callerNumber}</div>
      </div>
      <div class="p-6 flex items-center justify-center gap-10">
        <button id="decline" class="w-16 h-16 rounded-full bg-red-600">✖</button>
        <button id="accept" class="w-16 h-16 rounded-full bg-green-600">✔</button>
      </div>
    `;
    document.body.appendChild(overlay);

    // Basic ringtone via WebAudio (no external file)
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    let playing = true;
    (async function ring() {
      let t = 0;
      while (playing && t < ringSeconds * 1000) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 800;
        gain.gain.value = 0.1;
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        await wait(1200);
        osc.stop();
        t += 1200;
        await wait(300);
        t += 300;
      }
    })();

    const cleanup = () => {
      playing = false;
      overlay.remove();
      ctx.close().catch(() => {});
    };
    $("#decline", overlay).addEventListener("click", cleanup);
    $("#accept", overlay).addEventListener("click", cleanup);
  }

  // ---------- CROWD ALERT (simulation; optional Firebase) ----------
  async function broadcastCrowdAlert() {
    const pos = await getCurrentPosition();
    const message = prompt(
      "Briefly describe the situation (optional):",
      "SOS needed nearby. Please assist."
    );
    if (state.firebaseEnabled && window.db) {
      const { addDoc, collection, serverTimestamp } =
        window.firebase.firestore();
      await addDoc(collection(window.db, "alerts"), {
        message,
        position: pos,
        createdAt: serverTimestamp(),
      });
      toast("Alert posted to nearby users (demo)", "success");
    } else {
      // Local simulation
      toast(
        "Crowd alerted (local demo). Enable Firebase for realtime.",
        "success"
      );
    }
  }

  // ---------- GUARDIAN DASHBOARD (basic) ----------
  async function openGuardianDashboard() {
    ensureMapModal();
    showMapModal();
    clearRoute();
    await centerOnUser();

    // If logged in as guardian, you could subscribe to your ward's location in Firebase here.
    // Placeholder UI:
    toast(
      "Guardian Dashboard opened. (Add ward IDs + Firebase to track)",
      "info"
    );
  }

  // ---------- SAFE ROUTE ----------
  async function openSafeRoute() {
    showMapModal();
    clearRoute();
    await centerOnUser();
    $("#btn-set-dest")?.addEventListener("click", enablePickDestination, {
      once: true,
    });
    $("#btn-clear-route")?.addEventListener("click", clearRoute);
  }

  // ---------- FIREBASE (optional) ----------
  function initFirebase() {
    // If you want Firebase, uncomment and paste your config below.
    state.firebaseEnabled = true;
    const firebaseConfig = {
      apiKey: "YOUR_API_KEY",
      authDomain: "YOUR_DOMAIN",
      projectId: "YOUR_PROJECT_ID",
      storageBucket: "YOUR_BUCKET",
      messagingSenderId: "YOUR_SENDER_ID",
      appId: "YOUR_APP_ID",
    };
    window.firebaseApp = firebase.initializeApp(firebaseConfig);
    window.auth = firebase.auth();
    window.db = firebase.firestore();
  }

  // ---------- EVENT BINDINGS ----------
  function bindFeatureCards() {
    // Expect IDs added to feature cards:
    // #card-sos, #card-route, #card-fake, #card-crowd, #card-guardian, #card-police
    $("#card-sos")?.addEventListener("click", oneTapSOS);
    $("#card-route")?.addEventListener("click", openSafeRoute);
    $("#card-fake")?.addEventListener("click", () =>
      startFakeCall({ callerName: "Dad" })
    );
    $("#card-crowd")?.addEventListener("click", broadcastCrowdAlert);
    $("#card-guardian")?.addEventListener("click", openGuardianDashboard);
    $("#card-police")?.addEventListener("click", alertNearestPolice);

    // Optional: open contacts manager from navbar "Register" button for now
    const registerBtn = Array.from(document.querySelectorAll("button, a")).find(
      (el) => el.textContent?.trim().toLowerCase() === "register"
    );
    registerBtn?.addEventListener("click", (e) => {
      e.preventDefault();
      showContactsManager();
    });
  }

  // ---------- BOOT ----------
  window.addEventListener("DOMContentLoaded", async () => {
    loadContacts();
    initFirebase();
    bindFeatureCards();
    // Pre-warm geolocation (won't prompt until used on some browsers)
    // getCurrentPosition().catch(()=>{});
    console.log("Women Safety Companion booted ✅");
  });
})();
