/* Threadglow PWA layer: install prompt, update banner, daily nudge.
   Kept separate from app.js so game logic and the wordloom.v1 save are
   untouched. PWA preferences live under their own key.

   Reminder honesty: there is no backend here, so there is no real scheduled
   push. Web Push needs a VAPID server holding subscriptions; Periodic
   Background Sync only exists on Chrome/Android for installed apps, fires
   roughly every 12+ hours at the browser's discretion, and does not exist
   on iOS at all. Faking a "daily reminder" toggle on top of that would
   promise something that silently never arrives. So instead: an honest
   in-app daily/streak nudge on the home screen, refreshed whenever the app
   is opened or brought back to the front, plus an app-icon badge where the
   platform supports it. No notification permission is ever requested. */
(function () {
  "use strict";

  var PREFS_KEY = "threadglow.pwa.v1";
  var SAVE_KEY = "wordloom.v1"; /* read-only here; app.js owns this save */
  var DISMISS_DAYS = 30;

  function $(id) { return document.getElementById(id); }
  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; }
    catch (e) { return {}; }
  }
  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) {}
  }
  function loadSave() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; }
    catch (e) { return {}; }
  }
  function dateKey(d) {
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  var isStandalone =
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    window.navigator.standalone === true;
  var ua = navigator.userAgent || "";
  var isIOS = /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isIOSSafari = isIOS && /Safari/.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|GSA/.test(ua);

  /* ---------- Daily / streak nudge ---------- */
  var lastNudgeSig = "";
  function refreshNudge() {
    var el = $("dailyNudge");
    if (!el) return;
    var save = loadSave();
    var stats = save.stats || {};
    var daily = save.daily || {};
    var today = dateKey(new Date());
    var y = new Date(); y.setDate(y.getDate() - 1);
    var yesterday = dateKey(y);
    var doneToday = daily.date === today && daily.done === true;
    var streak = stats.dailyStreak || 0;
    var text, kind;
    if (doneToday) {
      kind = "done";
      text = streak > 1
        ? "✓ Today's daily is done — " + streak + "-day streak safe. Tomorrow brings five fresh words."
        : "✓ Today's daily is done. Tomorrow brings five fresh words.";
    } else if (streak > 0 && stats.lastDaily === yesterday) {
      kind = "risk";
      text = "🔥 Your " + streak + "-day streak is on the line. Today's five words keep it alive.";
    } else if (streak > 0 && stats.lastDaily === today) {
      kind = "waiting";
      text = "Today's daily is waiting — five words, easy to hard.";
    } else {
      kind = "waiting";
      text = "Today's daily is waiting — five words, easy to hard. No rush, it keeps till midnight.";
    }
    var sig = today + "|" + kind + "|" + streak + "|" + doneToday;
    if (sig !== lastNudgeSig) {
      lastNudgeSig = sig;
      el.textContent = text;
      el.dataset.kind = kind;
      el.hidden = false;
    }
    /* App-icon badge where supported (installed Chrome/Edge/Android).
       Guarded and standalone-only: in a plain tab this can reject. */
    if (isStandalone && "setAppBadge" in navigator) {
      try {
        var p = doneToday ? navigator.clearAppBadge() : navigator.setAppBadge(1);
        if (p && p.catch) p.catch(function () {});
      } catch (e) {}
    }
  }

  /* ---------- Install prompt ---------- */
  var deferredPrompt = null;
  function installDismissed() {
    var at = loadPrefs().installDismissedAt || 0;
    return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  }
  function showInstall(kind) {
    var card = $("installCard");
    if (!card || isStandalone || installDismissed()) return;
    var title = $("installTitle"), body = $("installBody"), btn = $("installBtn");
    if (kind === "ios") {
      title.textContent = "Keep Threadglow on your home screen";
      body.textContent = "Tap Share, then “Add to Home Screen”. One tap in, and it works offline after that.";
      btn.hidden = true;
    } else {
      title.textContent = "Keep Threadglow on your home screen";
      body.textContent = "One tap in, works offline, no app store. Your streak stays right where you left it.";
      btn.hidden = false;
    }
    card.hidden = false;
  }
  function hideInstall(remember) {
    var card = $("installCard");
    if (card) card.hidden = true;
    if (remember) {
      var p = loadPrefs();
      p.installDismissedAt = Date.now();
      savePrefs(p);
    }
  }

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    showInstall("prompt");
  });
  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    hideInstall(false);
  });

  function wireInstall() {
    var btn = $("installBtn"), dismiss = $("installDismiss");
    if (btn) btn.addEventListener("click", function () {
      if (!deferredPrompt) return;
      var promptEvent = deferredPrompt;
      deferredPrompt = null;
      promptEvent.prompt();
      if (promptEvent.userChoice) {
        promptEvent.userChoice.then(function (choice) {
          if (choice && choice.outcome === "accepted") hideInstall(false);
          else hideInstall(true);
        }).catch(function () { hideInstall(true); });
      } else {
        hideInstall(false);
      }
    });
    if (dismiss) dismiss.addEventListener("click", function () { hideInstall(true); });
    /* iOS Safari never fires beforeinstallprompt; show the manual route
       there, and only there. */
    if (isIOSSafari) showInstall("ios");
  }

  /* ---------- Service worker + update banner ---------- */
  var updateRequested = false;
  function showUpdateBanner(registration) {
    var banner = $("updateBanner");
    if (!banner) return;
    try {
      if (sessionStorage.getItem("threadglow.updateDismissed") === "1") return;
    } catch (e) {}
    banner.hidden = false;
    var btn = $("updateBtn"), dismiss = $("updateDismiss");
    if (btn) btn.onclick = function () {
      updateRequested = true;
      banner.hidden = true;
      if (registration.waiting) {
        registration.waiting.postMessage({ type: "SKIP_WAITING" });
      } else {
        window.location.reload();
      }
    };
    if (dismiss) dismiss.onclick = function () {
      banner.hidden = true;
      try { sessionStorage.setItem("threadglow.updateDismissed", "1"); } catch (e) {}
    };
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol !== "https:" &&
        location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      /* Reload only when the player tapped "update" — never on first
         install (clients.claim) and never silently mid-game. The tap is
         the gate; do not also require a controller at registration time,
         or first-visit players who update in the same session never reload. */
      if (updateRequested) window.location.reload();
    });
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(function (registration) {
        if (registration.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(registration);
        }
        registration.addEventListener("updatefound", function () {
          var worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", function () {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              showUpdateBanner(registration);
            }
          });
        });
        /* Check for a new build when the app comes back to the front,
           and hourly if it stays open. updateViaCache:"none" above keeps
           the browser from serving sw.js itself out of HTTP cache. */
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "visible") {
            registration.update().catch(function () {});
            refreshNudge();
          }
        });
        setInterval(function () { registration.update().catch(function () {}); }, 60 * 60 * 1000);
      })
      .catch(function (err) {
        if (window.console && console.warn) console.warn("Threadglow offline mode unavailable:", err);
      });
  }

  /* ---------- Wire up ---------- */
  function init() {
    wireInstall();
    refreshNudge();
    registerServiceWorker();
    window.addEventListener("focus", refreshNudge);
    /* Returning home after finishing the daily refreshes the nudge. */
    var home = $("homeScreen");
    if (home && "MutationObserver" in window) {
      new MutationObserver(function () {
        if (!home.classList.contains("hidden")) refreshNudge();
      }).observe(home, { attributes: true, attributeFilter: ["class"] });
    }
    /* Midnight rollover while the app sits open. */
    setInterval(refreshNudge, 60 * 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.__tgPwa = { refreshNudge: refreshNudge, isStandalone: isStandalone };
})();
