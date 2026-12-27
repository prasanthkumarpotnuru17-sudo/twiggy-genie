import React, {
  useState as state,
  useEffect as effect,
  useRef as ref,
} from "react";
import { createRoot } from "react-dom/client";
import {
  MapPin,
  ChevronDown,
  Compass,
  ShoppingBag,
  UserRound,
  ReceiptText,
  Mic,
  ArrowUp,
  ArrowUpRight,
  X,
  Plus,
  Minus,
  Square,
  Volume2,
  VolumeX,
  Star,
  Clock3,
  Sparkles,
  MessageCircle,
  Camera,
} from "lucide-react";
import "@fontsource-variable/manrope/index.css";
import "@fontsource-variable/inter/index.css";
import "./style.css";
const defaultGroups = [
  ["Something spicy", "spicy", "Something spicy"],
  ["Under ₹300", "pizza", "Under ₹300"],
  ["Healthy meals", "healthy", "Healthy meals"],
  ["Quick delivery", "quick", "Quick delivery"],
  ["Desserts", "dessert", "Desserts"],
  ["Surprise me", "biryani", "Suggest something to eat"],
];
const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  } catch {
    return "Asia/Kolkata";
  }
};
const cities = ["Bengaluru", "Mumbai", "Hyderabad", "Delhi", "Pune", "Chennai"];
async function api(
  path,
  data,
  method = data ? "POST" : "GET",
  signal,
  key = crypto.randomUUID(),
  conversationId,
  profileVersion,
) {
  const res = await fetch("/api/" + path, {
    method,
    signal,
    headers: {
      "Idempotency-Key": key,
      ...(profileVersion == null
        ? {}
        : { "X-Profile-Version": String(profileVersion) }),
      ...(conversationId ? { "X-Conversation-Id": conversationId } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(Error(result.message || "Try again"), {
      status: res.status,
      code: result.error,
    });
  return result;
}
function Genie() {
  return (
    <svg className="genie" viewBox="0 0 100 90" aria-hidden="true">
      <defs>
        <linearGradient id="g" x2=".3" y2="1">
          <stop stopColor="#ff9949" />
          <stop offset="1" stopColor="#f44313" />
        </linearGradient>
      </defs>
      <path
        fill="url(#g)"
        d="M49 13C8 13 2 62 33 74L25 86Q44 84 56 78C97 74 96 13 49 13"
      />
      <path
        fill="#fff8ef"
        d="M29 42Q31 31 50 32Q72 31 72 47C72 69 24 68 29 42"
      />
      <g fill="#372318">
        <rect x="40" y="41" width="5" height="12" rx="3" />
        <rect x="56" y="41" width="5" height="12" rx="3" />
      </g>
      <path
        fill="#ff8d23"
        d="M81 0Q82 12 93 13Q82 15 81 26Q79 15 69 13Q79 11 81 0M13 16Q14 23 21 24Q14 25 13 32Q12 25 5 24Q12 23 13 16"
      />
    </svg>
  );
}
const TRACE_LABELS = {
  search_restaurants: "Searching available restaurants",
  get_menu: "Checking menus & availability",
  view_cart: "Reading your cart",
  add_to_cart: "Adding item to cart",
  update_cart: "Updating your cart",
  preview_order: "Preparing order preview",
  place_order: "Placing demo order",
  track_order: "Checking order status",
  cancel_order: "Cancelling order",
  list_orders: "Checking past orders",
  recommend_menu: "Checking meal-time & weather picks",
  multimodal_identify: "Analyzing food photo",
  fuzzy_spell_correct: "Understanding spelling",
  genie_orchestrator: "Drafting personalized reply",
  language_assistant: "Preparing reply",
};
const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const ORDER_STEP_LABELS = {
  PLACED: "Placed",
  ACCEPTED: "Accepted",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "On the way",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
function customerTrace(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && t.name !== "ml_intent_ensemble" && TRACE_LABELS[t.name]);
}
function OrderTrackerCard({ order: initialOrder, onCancel, waiting }) {
  const [live, setLive] = state(initialOrder);
  const [conn, setConn] = state("live");
  effect(() => {
    setLive(initialOrder);
  }, [initialOrder.order_id, initialOrder.status]);
  effect(() => {
    const terminal = live.status === "DELIVERED" || live.status === "CANCELLED";
    if (terminal) {
      setConn("done");
      return;
    }
    let es = null;
    let retryTimer = null;
    let cancelled = false;
    let attempt = 0;
    const connectStream = () => {
      if (cancelled) return;
      setConn(attempt === 0 ? "live" : "reconnecting");
      es = new EventSource("/api/orders/" + live.order_id + "/events");
      es.onmessage = (ev) => {
        try {
          const updated = JSON.parse(ev.data);
          attempt = 0;
          setConn(updated.status === "DELIVERED" || updated.status === "CANCELLED" ? "done" : "live");
          setLive(updated);
          if (updated.status === "DELIVERED" || updated.status === "CANCELLED") {
            es?.close();
          }
        } catch {}
      };
      es.onerror = () => {
        es?.close();
        if (cancelled) return;
        attempt++;
        setConn("reconnecting");
        retryTimer = setTimeout(connectStream, Math.min(8000, 1500 * attempt));
      };
    };
    connectStream();
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      es?.close();
    };
  }, [live.order_id, live.status === "DELIVERED" || live.status === "CANCELLED"]);
  const idx = ORDER_STEPS.indexOf(live.status);
  const canCancel = ["PLACED", "ACCEPTED"].includes(live.status);
  return (
    <div className="order-track-card" role="region" aria-label={"Live order " + live.order_id.slice(0, 8)}>
      <div className="order-track-head">
        <div>
          <small className="order-track-id">
            Order #{live.order_id.slice(0, 8)}
            {live.restaurant?.name ? ` · ${live.restaurant.name}` : ""}
          </small>
          <strong className="order-track-status">
            {ORDER_STEP_LABELS[live.status] || live.status.replaceAll("_", " ")} · ₹{live.total}
          </strong>
        </div>
        <span className={"live-badge " + conn}>
          {conn === "done"
            ? live.status === "CANCELLED" ? "Cancelled" : "Complete"
            : conn === "reconnecting" ? "Reconnecting" : "Live"}
        </span>
      </div>
      <div className="order-track-items">
        {(live.items || []).map((i) => `${i.quantity} × ${i.name}`).join(", ")}
        {live.eta_minutes ? ` · ETA ~${live.eta_minutes} min` : ""}
      </div>
      {live.status === "CANCELLED" ? (
        <div className="order-cancelled-note">This demo order was cancelled.</div>
      ) : (
        <ol className="order-timeline" aria-label="Order progress">
          {ORDER_STEPS.map((st, sIdx) => (
            <li
              key={st}
              className={sIdx < idx ? "done" : sIdx === idx ? "active" : ""}
              aria-current={sIdx === idx ? "step" : undefined}
            >
              <span className="step-dot" aria-hidden="true" />
              <span className="step-lbl">{ORDER_STEP_LABELS[st]}</span>
            </li>
          ))}
        </ol>
      )}
      {canCancel && onCancel && (
        <button
          type="button"
          className="order-cancel-btn"
          disabled={waiting}
          onClick={() => onCancel(live)}
        >
          Cancel order
        </button>
      )}
    </div>
  );
}
function TracePanel({ trace, live = false }) {
  const rows = customerTrace(trace);
  if (!rows.length && !live) return null;
  const hasFail = rows.some((r) => r.status === "failed");
  return (
    <details className="trace-panel">
      <summary>
        <span className={"trace-dot" + (live ? " live" : hasFail ? " fail" : "")} aria-hidden="true" />
        {live
          ? `Working… ${rows.length ? `(${rows.length} step${rows.length === 1 ? "" : "s"})` : ""}`
          : `${rows.length} step${rows.length === 1 ? "" : "s"} ${hasFail ? "· note" : "✓"}`}
      </summary>
      <ul>
        {rows.map((r, idx) => (
          <li key={idx} className={r.status === "failed" ? "failed" : "ok"}>
            <span className="trace-mark" aria-hidden="true">
              {r.status === "failed" ? "!" : "✓"}
            </span>
            <span className="trace-name">{TRACE_LABELS[r.name] || r.name}</span>
            {r.summary && <small className="trace-sum">{r.summary}</small>}
          </li>
        ))}
      </ul>
    </details>
  );
}
function App() {
  const [profile, P] = state(null),
    [cart, C] = state({ items: [], total: 0 }),
    [panel, D] = state(""),
    [messages, M] = state([]),
    [text, T] = state(""),
    [busy, B] = state(false),
    [err, E] = state(""),
    [preview, V] = state(null),
    [orders, O] = state([]),
    [voice, W] = state(""),
    [mute, S] = state(false),
    [query, Q] = state(""),
    [items, I] = state([]),
    [name, N] = state(() => {
      try {
        return localStorage.getItem("name") || "";
      } catch {
        return "";
      }
    }),
    [lang, L] = state("en-IN");
  const [sort, Sort] = state("Recommended"),
    [limit, Limit] = state(100000),
    [undo, U] = state(false),
    [spoken, A] = state(false);
  const [swap, Swap] = state(null),
    [email, Email] = state(""),
    [eta, Eta] = state(120);
  const stop = ref(),
    mic = ref(),
    end = ref(),
    dialog = ref(),
    trigger = ref(),
    composerInput = ref(),
    fileInput = ref();
  const [conversationId, setConversation] = state(() => crypto.randomUUID());
  const [viewId, setView] = state();
  const [permissions, setPermissions] = state({
    sessionAllergens: [],
    safetyHold: false,
  });
  const [writing, setWriting] = state(false);
  const [rechecking, setRechecking] = state(true);
  const [unverified, setUnverified] = state(false);
  const [menuState, setMenuState] = state("loading");
  const [menuVersion, refreshMenu] = state(0);
  const [uncertain, setUncertain] = state(null);
  const [repeat, setRepeat] = state(false);
  const [notice, setNotice] = state("");
  const [mealInfo, setMealInfo] = state(null);
  const [attachment, setAttachment] = state(null);
  const [streamingText, setStreamingText] = state("");
  const [streamingTrace, setStreamingTrace] = state([]);
  const [expandedCards, setExpandedCards] = state({});
  const recorderRef = ref(null);
  const vadTimerRef = ref(null);
  const audioCtxRef = ref(null);
  const syncNo = ref(0),
    writeLock = ref(false),
    menuRequest = ref(),
    channel = ref();
  const current = ref({ revision: -1, profileVersion: undefined });
  const turn = ref(null);
  const reviewGeneration = ref(0);
  function invalidateReview() {
    reviewGeneration.current++;
    V(null);
  }
  const waiting = writing || busy || unverified || rechecking;
  const blocked = permissions.safetyHold || cart.warnings?.length > 0;
  const unsaved = permissions.sessionAllergens.filter(
    (x) => !profile?.allergens.includes(x),
  );
  function broadcast(type) {
    channel.current?.postMessage({ type });
  }
  function invalidateCards() {
    menuRequest.current?.abort();
    I([]);
    setMenuState("loading");
    setView(undefined);
    M((ms) =>
      ms.map((m) =>
        m.options ? { ...m, options: undefined, filters: undefined } : m,
      ),
    );
    invalidateReview();
    Swap(null);
    U(false);
  }
  function installCart(next, mine = false) {
    if (
      next.revision < current.current.revision ||
      (next.profileVersion != null &&
        next.profileVersion !== current.current.profileVersion)
    )
      return false;
    if (next.revision !== current.current.revision) {
      invalidateReview();
      Swap(null);
      U(mine);
    }
    current.current.revision = next.revision;
    C(next);
    return true;
  }
  async function reconcile(initial = false) {
    const n = ++syncNo.current;
    setRechecking(true);
    try {
      let user = await api("profile").catch(async (e) => {
        if (!initial || e.status !== 401) throw e;
        await api("auth/guest", {});
        return api("profile");
      });
      const [fresh, receipt] = await Promise.all([api("cart"), api("orders")]);
      if (n !== syncNo.current) return;
      if (
        fresh.profileVersion != null &&
        fresh.profileVersion !== user.profileVersion
      )
        throw Error("Preferences changed during refresh. Check again.");
      const changed = current.current.profileVersion !== user.profileVersion;
      if (changed) {
        invalidateCards();
        current.current.profileVersion = user.profileVersion;
        refreshMenu((v) => v + 1);
      }
      setPermissions({
        sessionAllergens: user.sessionAllergens || [],
        safetyHold: !!user.safetyHold,
      });
      P(user.profile);
      Email(user.email);
      installCart(fresh);
      O(receipt.orders);
      setUnverified(false);
      // Restore active order tracking card into chat after refresh if session had one.
      if (initial && Array.isArray(receipt.orders)) {
        try {
          const savedIds = JSON.parse(sessionStorage.getItem("twiggy-chat-orders") || "[]");
          const activeFromSaved = receipt.orders.filter((o) => savedIds.includes(o.order_id));
          if (activeFromSaved.length) {
            M((ms) =>
              ms.length
                ? ms
                : activeFromSaved.map((o) => ({
                    kind: "order",
                    text: "Order #" + o.order_id.slice(0, 8) + " live status:",
                    order: o,
                  })),
            );
          }
        } catch {}
      }
      // Refresh weather + meal period for the user's active city
      fetch(
        "/api/meal-period?tz=" +
          encodeURIComponent(browserTimeZone()) +
          "&city=" +
          encodeURIComponent(user.profile.city),
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.mealLabel) setMealInfo(d);
        })
        .catch(() => {});
      return fresh;
    } catch (e) {
      if (n === syncNo.current) {
        setUnverified(true);
        invalidateCards();
        E(
          e.status === 401
            ? "Your session expired. Reload to reconnect."
            : e.message,
        );
      }
      return null;
    } finally {
      if (n === syncNo.current) setRechecking(false);
    }
  }
  async function run(fn, placingOrder = false) {
    if (writeLock.current || turn.current) return;
    writeLock.current = true;
    setWriting(true);
    E("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      invalidateReview();
      Swap(null);
      if (
        !e.status ||
        e.status >= 500 ||
        e.status === 409 ||
        e.status === 401
      ) {
        const version = current.current.profileVersion;
        const latest = await reconcile();
        if (latest) {
          broadcast(
            version === current.current.profileVersion ? "cart" : "profile",
          );
          if (placingOrder) open("Orders");
          E(
            placingOrder && !e.status
              ? "The order response was interrupted. Check your latest orders below before placing another. Your cart total is ₹" +
                  latest.total +
                  "."
              : e.message +
                  " Current cart ₹" +
                  latest.total +
                  ". Review it before trying again.",
          );
        }
      } else E(e.message);
    } finally {
      writeLock.current = false;
      setWriting(false);
    }
  }
  effect(() => {
    reconcile(true);
    fetch("/api/meal-period?tz=" + encodeURIComponent(browserTimeZone()))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.mealLabel) setMealInfo(d);
      })
      .catch(() => {});
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel("twiggy-session");
      channel.current.onmessage = (e) => {
        if (e.data?.type === "account") {
          location.reload();
          return;
        }
        if (e.data?.type === "review") {
          invalidateReview();
          return;
        }
        if (e.data?.type === "profile") {
          invalidateCards();
          refreshMenu((v) => v + 1);
          if (
            dialog.current?.open &&
            ["Profile", "Delivery"].includes(
              dialog.current.getAttribute("data-panel"),
            )
          )
            open("");
        }
        reconcile();
      };
    }
    const focus = () => {
      if (!document.hidden && current.current.revision >= 0) reconcile();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      channel.current?.close();
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, []);
  effect(() => {
    if (!panel) return;
    const node = dialog.current;
    node.showModal();
    if (panel === "Cart" || panel === "Orders") reconcile();
    let timer;
    const streams = [];
    if (panel === "Orders") {
      timer = setInterval(() => {
        if (!writeLock.current) reconcile();
      }, 5000);
      // G3 Live order tracking via SSE for active orders
      for (const o of orders) {
        if (["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"].includes(o.status)) {
          const es = new EventSource("/api/orders/" + o.order_id + "/events");
          es.onmessage = (ev) => {
            try {
              const updated = JSON.parse(ev.data);
              O((prev) => prev.map((x) => (x.order_id === updated.order_id ? updated : x)));
            } catch {}
          };
          streams.push(es);
        }
      }
    }
    return () => {
      clearInterval(timer);
      for (const es of streams) es.close();
      node.close();
    };
  }, [panel]);
  effect(() => {
    if (!preview?.expires_at) return;
    const timer = setTimeout(
      () => {
        invalidateReview();
        E("This review has expired. Please review your cart again.");
      },
      Math.max(0, Date.parse(preview.expires_at) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [preview]);
  effect(() => {
    if (panel !== "Explore" || permissions.safetyHold || unverified) return;
    const ctrl = new AbortController();
    menuRequest.current = ctrl;
    const get = (path) => api(path, undefined, "GET", ctrl.signal);
    I([]);
    setMenuState("loading");
    (async () => {
      try {
        const a = await get("restaurants");
        const next = (
          await Promise.all(
            a.restaurants.map(async (r) =>
              (
                await get("restaurants/" + r.id + "/menu?available_only=true")
              ).dishes.map((d) => ({ ...d, restaurant: r.name })),
            ),
          )
        ).flat();
        if (!ctrl.signal.aborted) {
          I(next);
          setMenuState("ready");
        }
      } catch (e) {
        if (!ctrl.signal.aborted) {
          I([]);
          setMenuState("failed");
          E(e.message);
        }
      }
    })();
    return () => ctrl.abort();
  }, [panel, menuVersion, permissions.safetyHold, unverified]);
  effect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);
  function open(p) {
    if (!panel && p) trigger.current = document.activeElement;
    if (!p) {
      dialog.current?.close();
      const previous = trigger.current;
      requestAnimationFrame(() => {
        if (!dialog.current?.open)
          (previous?.isConnected && previous !== document.body
            ? previous
            : composerInput.current
          )?.focus({ preventScroll: true });
      });
    }
    menuRequest.current?.abort();
    I([]);
    setMenuState("loading");
    Swap(null);
    E("");
    invalidateReview();
    D(p);
  }
  function reset() {
    T("");
    A(false);
    mic.current?.abort();
    silence();
    run(async () => {
      await api("reset", { conversationId });
      setConversation(crypto.randomUUID());
      setView(undefined);
      Swap(null);
      M([]);
      U(false);
      setRepeat(false);
      setUncertain(null);
      setStreamingTrace([]);
      try {
        sessionStorage.removeItem("twiggy-chat-orders");
      } catch {}
      requestAnimationFrame(() => composerInput.current?.focus());
    });
  }
  function stopMediaRecorder() {
    clearInterval(vadTimerRef.current);
    vadTimerRef.current = null;
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    } catch {}
    recorderRef.current = null;
    try {
      audioCtxRef.current?.close();
    } catch {}
    audioCtxRef.current = null;
  }
  function silence() {
    stopMediaRecorder();
    window.speechSynthesis?.cancel();
    W("");
  }
  function fallbackBrowserSpeech() {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!R) return E("Voice input unavailable. Type your message instead.");
    let m = (mic.current = new R());
    m.lang = lang;
    m.interimResults = true;
    m.onresult = (e) => {
      if (e.results[0].isFinal) {
        T(e.results[0][0].transcript);
        A(true);
      }
    };
    m.onerror = (e) => {
      if (e.error === "aborted") return;
      E(
        ["not-allowed", "service-not-allowed"].includes(e.error)
          ? "Microphone permission denied. Open site settings beside your address bar, allow the microphone, then reload and tap the mic. You can still type."
          : "Microphone · " + e.error + ". You can still type.",
      );
    };
    m.onend = () => {
      mic.current = null;
      W("");
    };
    W("Listening · review before sending");
    try {
      m.start();
    } catch {
      mic.current = null;
      W("");
      E("Microphone unavailable. Type your message instead.");
    }
  }
  async function listen() {
    if (recorderRef.current || mic.current) {
      silence();
      mic.current?.abort();
      return;
    }
    silence();
    // Prefer MediaRecorder + client-side Web Audio RMS silence gate -> Groq Whisper
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        let peakRms = 0;
        let activeFrames = 0;
        let totalFrames = 0;
        if (AudioCtx) {
          const ac = (audioCtxRef.current = new AudioCtx());
          const src = ac.createMediaStreamSource(stream);
          const analyser = ac.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const buf = new Float32Array(analyser.fftSize);
          vadTimerRef.current = setInterval(() => {
            analyser.getFloatTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
            const rms = Math.sqrt(sum / buf.length);
            totalFrames++;
            if (rms > peakRms) peakRms = rms;
            if (rms >= 0.015) activeFrames++;
          }, 50);
        }
        const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"].find((t) =>
          MediaRecorder.isTypeSupported?.(t),
        );
        const rec = (recorderRef.current = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream));
        const chunks = [];
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        rec.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          clearInterval(vadTimerRef.current);
          vadTimerRef.current = null;
          try { audioCtxRef.current?.close(); } catch {}
          audioCtxRef.current = null;
          recorderRef.current = null;
          const mime = rec.mimeType || preferred || "audio/webm";
          const blob = new Blob(chunks, { type: mime });
          if (blob.size < 600 || (totalFrames >= 4 && peakRms < 0.012 && activeFrames === 0)) {
            W("");
            E("No speech detected. Tap the microphone and speak clearly, or type your message.");
            return;
          }
          W("Processing audio…");
          try {
            const arr = new Uint8Array(await blob.arrayBuffer());
            let bin = "";
            for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
            const b64 = btoa(bin);
            const res = await fetch("/api/voice/transcribe", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ audioBase64: b64, mimeType: mime, language: lang }),
            });
            const data = await res.json();
            if (!res.ok) {
              W("");
              fallbackBrowserSpeech();
              return;
            }
            if (data.skipped || !String(data.text || "").trim()) {
              W("");
              E("No speech detected. Try again or type your message.");
              return;
            }
            T(String(data.text).trim());
            A(true);
            W("");
            requestAnimationFrame(() => composerInput.current?.focus());
          } catch {
            W("");
            E("Couldn’t transcribe audio. Please type your message.");
          }
        };
        W("Listening · tap Stop when done");
        rec.start();
        return;
      } catch (e) {
        if (e?.name === "NotAllowedError" || e?.name === "PermissionDeniedError") {
          return E("Microphone permission denied. Allow microphone access in browser settings or type your message.");
        }
        fallbackBrowserSpeech();
        return;
      }
    }
    fallbackBrowserSpeech();
  }
  function message(text, imagePayload) {
    return {
      text,
      conversationId,
      viewId,
      revision: cart.revision,
      profileVersion: current.current.profileVersion,
      timeZone: browserTimeZone(),
      ...(imagePayload ? { image: imagePayload } : {}),
    };
  }
  async function chatStream(body, signal, key) {
    const res = await fetch("/api/chat/stream", {
      method: "POST",
      signal,
      headers: {
        "Idempotency-Key": key,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let result = {};
      try {
        result = await res.json();
      } catch {}
      throw Object.assign(Error(result.message || "Try again"), {
        status: res.status,
        code: result.error,
      });
    }
    if (!res.body || !res.headers.get("content-type")?.includes("text/event-stream")) {
      return res.json();
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let streamed = "";
    let finalResult = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const blocks = buf.split("\n\n");
      buf = blocks.pop() ?? "";
      for (const block of blocks) {
        let ev = "message";
        let dataLine = "";
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) ev = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        let parsed;
        try {
          parsed = JSON.parse(dataLine);
        } catch {
          continue;
        }
        if (ev === "delta" && parsed.chunk) {
          streamed += parsed.chunk;
          setStreamingText(streamed);
        } else if (ev === "trace" && parsed.name) {
          setStreamingTrace((prev) => {
            const copy = [...prev];
            if (parsed.name === "get_menu" && copy.at(-1)?.name === "get_menu") {
              copy[copy.length - 1] = parsed;
              return copy;
            }
            return [...copy, parsed];
          });
        } else if (ev === "done") {
          finalResult = parsed;
        } else if (ev === "error") {
          throw Object.assign(Error(parsed.message || "Try again"), { status: 400 });
        }
      }
    }
    if (!finalResult) throw Error("Connection interrupted. Check your cart.");
    return finalResult;
  }
  function handleImageSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return E("Please choose a JPEG, PNG, or WebP food photo.");
    }
    if (file.size > 2_000_000) {
      return E("Please pick an image smaller than 2 MB.");
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const idx = dataUrl.indexOf(",");
      if (idx > 0) {
        setAttachment({
          mimeType: file.type,
          base64: dataUrl.slice(idx + 1),
          previewUrl: dataUrl,
          name: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
  }
  async function ask(q, confirmed = false) {
    const imgNow = attachment;
    const trimmed = q.trim() || (imgNow ? "What dishes match this photo?" : "");
    if (!trimmed || turn.current || writeLock.current || unverified || !profile)
      return;
    // A retry can only replay the exact same request and idempotency key.
    // A changed cart, visible list or previous receipt needs a separate decision.
    const retry =
      !confirmed && uncertain?.query.toLowerCase() === trimmed.toLowerCase() && !imgNow;
    if (
      retry &&
      (uncertain.received ||
        uncertain.revision !== cart.revision ||
        uncertain.profile !== current.current.profileVersion ||
        uncertain.body.viewId !== viewId)
    ) {
      setRepeat(true);
      return;
    }
    const payloadImage = imgNow
      ? { mimeType: imgNow.mimeType, base64: imgNow.base64 }
      : undefined;
    const action = retry
      ? uncertain
      : {
          query: trimmed,
          key: crypto.randomUUID(),
          body: message(trimmed, payloadImage),
          revision: cart.revision,
          profile: current.current.profileVersion,
        };
    turn.current = action;
    setRepeat(false);
    setAttachment(null);
    setStreamingText("");
    setStreamingTrace([]);
    E("");
    setNotice("");
    Swap(null);
    silence();
    mic.current?.abort();
    T("");
    B(true);
    M((ms) => [
      ...ms,
      { user: trimmed, ...(imgNow ? { previewUrl: imgNow.previewUrl } : {}) },
    ]);
    requestAnimationFrame(() =>
      composerInput.current?.focus({ preventScroll: true }),
    );
    const ctrl = (stop.current = new AbortController());
    try {
      const r = await chatStream(action.body, ctrl.signal, action.key);
      if (ctrl.signal.aborted) throw new DOMException("Stopped", "AbortError");
      if (
        action.profile !== current.current.profileVersion &&
        !r.safetyChanged
      ) {
        E("Preferences changed. Please ask again.");
        await reconcile();
        return;
      }
      if (
        r.safetyChanged ||
        (r.profileVersion != null &&
          r.profileVersion !== current.current.profileVersion)
      ) {
        invalidateCards();
        broadcast("profile");
        const fresh = await reconcile();
        if (
          !fresh ||
          (r.profileVersion != null &&
            r.profileVersion !== current.current.profileVersion)
        ) {
          E("Check your preferences and ask again.");
          return;
        }
      }
      const newView = Array.isArray(r.options);
      if (newView) setView(r.viewId);
      M((ms) => [
        ...(newView
          ? ms.map((m) => (m.options ? { ...m, options: undefined } : m))
          : ms),
        r,
      ]);
      if (
        r.cart &&
        installCart(r.cart, r.kind === "edit") &&
        r.cart.revision !== action.revision
      )
        broadcast("cart");
      if (r.open) open("Cart");
      if (r.ordersChanged) {
        broadcast("cart");
        await reconcile();
      }
      if (r.order?.order_id) {
        try {
          const prevIds = JSON.parse(sessionStorage.getItem("twiggy-chat-orders") || "[]");
          sessionStorage.setItem(
            "twiggy-chat-orders",
            JSON.stringify([...new Set([...prevIds, r.order.order_id])].slice(-5)),
          );
        } catch {}
      }
      if (r.ordersOpen) open("Orders");
      if (r.swap && cart.revision === current.current.revision) Swap(r.swap);
      if (!mute && spoken && window.speechSynthesis) speak(r.text);
      if (retry || confirmed) setUncertain(null);
    } catch (e) {
      invalidateReview();
      if (e.status && e.status < 500 && e.status !== 409 && e.status !== 401) {
        E(e.message);
        return;
      }
      const interrupted = e.name === "AbortError" ? "Stopped." : e.message;
      if (e.code === "DUPLICATE") {
        setUncertain({ ...action, received: true });
        setRepeat(true);
      } else if (!e.status || e.status >= 500) setUncertain(action);
      const latest = await reconcile();
      if (latest) {
        const changed = latest.revision !== action.revision;
        if (action.profile !== current.current.profileVersion)
          broadcast("profile");
        else if (changed) broadcast("cart");
        const summary =
          interrupted +
          (changed ? " Your cart changed." : "") +
          " Current cart ₹" +
          latest.total +
          ".";
        if (e.name === "AbortError") setNotice(summary);
        else E(summary);
      }
    } finally {
      turn.current = null;
      setStreamingText("");
      setStreamingTrace([]);
      A(false);
      B(false);
    }
  }
  async function savePreferences(next, onSaved) {
    invalidateCards();
    await api(
      "profile",
      next,
      "PUT",
      undefined,
      undefined,
      conversationId,
      current.current.profileVersion,
    );
    onSaved?.();
    broadcast("profile");
    if (await reconcile()) open("");
  }
  async function replaceLines(items) {
    const next = await api(
      "cart",
      { items, revision: cart.revision },
      "PUT",
      undefined,
      undefined,
      conversationId,
      current.current.profileVersion,
    );
    installCart(next, true);
    broadcast("cart");
  }
  function speak(t) {
    silence();
    if (mute || !window.speechSynthesis) return;
    let s = new SpeechSynthesisUtterance(t);
    s.lang = lang;
    s.onend = s.onerror = () => W("");
    W("Speaking");
    speechSynthesis.speak(s);
  }
  function change(d, n) {
    run(async () => {
      if (n > 0 && cart.restaurant && cart.restaurant.id !== d.restaurant_id) {
        Swap(d);
        return;
      }
      let lines = cart.items.map((i) => ({
        dish_id: i.id,
        quantity: i.quantity,
      }));
      let l = lines.find((i) => i.dish_id === d.id);
      if (l) l.quantity += n;
      else lines.push({ dish_id: d.id, quantity: n });
      await replaceLines(lines.filter((i) => i.quantity));
    });
  }
  const visible = items
    .filter(
      (d) =>
        d.eta_minutes <= eta &&
        d.price <= limit &&
        (d.name + d.restaurant)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Fastest"
        ? a.eta_minutes - b.eta_minutes
        : sort === "Lowest price"
          ? a.price - b.price
          : 0,
    );
  const switchPrompt = swap && (
    <aside role="alert">
      <div>
        Replace your entire {cart.restaurant?.name} cart (₹{cart.total}) with{" "}
        {swap.name} from {swap.restaurant} for ₹{swap.price}?
        <section>
          <button onClick={() => Swap(null)}>Keep cart</button>
          <button
            disabled={waiting || blocked}
            onClick={() =>
              run(async () => {
                await replaceLines(
                  swap.lines || [{ dish_id: swap.id, quantity: 1 }],
                );
                Swap(null);
                U(true);
              })
            }
          >
            Replace cart
          </button>
        </section>
      </div>
    </aside>
  );
  function renderText(str) {
    const parts = String(str ?? "").split(/(\*\*[^*]+\*\*)/g);
    return parts.map((p, idx) =>
      p.startsWith("**") && p.endsWith("**") && p.length > 4 ? (
        <strong key={idx} className="inline-bold">
          {p.slice(2, -2)}
        </strong>
      ) : (
        <React.Fragment key={idx}>{p}</React.Fragment>
      ),
    );
  }
  function formatFilters(filters) {
    if (!filters || typeof filters !== "object") return [];
    const pills = [];
    if (filters.min_price != null && filters.max_price != null) {
      pills.push(`₹${filters.min_price}–₹${filters.max_price}`);
    } else if (filters.max_price != null) {
      pills.push(`Under ₹${filters.max_price}`);
    } else if (filters.min_price != null) {
      pills.push(`Over ₹${filters.min_price}`);
    }
    if (filters.max_eta_minutes != null) pills.push(`≤ ${filters.max_eta_minutes} min`);
    if (filters.diet === "veg") pills.push("Vegetarian");
    else if (filters.diet === "jain") pills.push("Jain");
    else if (filters.diet === "eggetarian") pills.push("Eggetarian");
    else if (filters.diet === "nonveg") pills.push("Non-veg");
    if (filters.max_spice != null && filters.max_spice <= 2) pills.push("Mild spice");
    else if (filters.min_spice != null && filters.min_spice >= 4) pills.push("Spicy");
    if (Array.isArray(filters.exclude) && filters.exclude.length) {
      pills.push(...filters.exclude.map((x) => `No ${String(x).replaceAll("_", " ")}`));
    }
    if (Array.isArray(filters.exclude_allergens) && filters.exclude_allergens.length) {
      pills.push(...filters.exclude_allergens.map((x) => `No ${String(x).replaceAll("_", " ")}`));
    }
    if (filters.meal_period) {
      const labels = {
        breakfast: "Breakfast options",
        lunch: "Lunch options",
        evening_snacks: "Evening snacks",
        dinner: "Dinner options",
        late_night: "Late-night options",
      };
      if (labels[filters.meal_period]) pills.push(labels[filters.meal_period]);
    }
    if (Array.isArray(filters.topic) && filters.topic.length) {
      pills.push(filters.topic.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" · "));
    } else if (typeof filters.query === "string" && filters.query.trim()) {
      const q = filters.query.trim();
      pills.push(q.charAt(0).toUpperCase() + q.slice(1));
    }
    return pills;
  }
  function card(d, inCart = false, optionIndex = null) {
    // Audited dish-to-image map: only use verified category-appropriate photos.
    // Dosa, idli, rice, chaat, beverages get a clean placeholder instead of a wrong photo.
    const nameL = (d.name || "").toLowerCase();
    const photo = nameL.includes("biryani")
      ? "biryani"
      : nameL.includes("pizza")
        ? "pizza"
        : nameL.includes("salad") || nameL.includes("soup")
          ? "healthy"
          : nameL.includes("burger")
            ? "quick"
            : /rasmalai|gulab|jamun|brownie|kheer|halwa|cake|custard|kulfi|jalebi|barfi/.test(nameL)
              ? "dessert"
              : /paneer|chicken|mutton|tikka|curry|masala/.test(nameL) && !nameL.includes("dosa") && !nameL.includes("chai")
                ? "spicy"
                : null;
    const qty = cart.items.find((i) => i.id === d.id)?.quantity || 0;
    const dietClass =
      d.veg_type === "veg"
        ? "diet-dot veg"
        : d.veg_type === "egg"
          ? "diet-dot egg"
          : "diet-dot nonveg";
    return (
      <article key={d.id} className={inCart ? "dish-card in-cart" : "dish-card"}>
        {photo ? (
          <img src={"/" + photo + ".jpg"} alt={d.name} loading="lazy" />
        ) : (
          <div className="dish-thumb-fallback" aria-hidden="true">
            {d.name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="info">
          <small className="card-meta">
            {optionIndex != null && <span className="opt-badge">#{optionIndex}</span>}
            <span className={dietClass} title={d.veg_type} aria-label={d.veg_type} />
            <span>{d.restaurant || cart.restaurant?.name}</span>
            <span className={d.available === false ? "avail-off" : "avail-on"}>
              {d.available === false ? "Unavailable" : "Available"}
            </span>
          </small>
          <h3>{d.name}</h3>
          <div className="card-stats">
            <b>₹{d.price}</b>
            <small>
              {" · "}
              <Star />
              {d.rating} · <Clock3 />
              {d.eta_minutes} min · Spice {d.spice_level}/5
            </small>
          </div>
          {d.allergens?.length > 0 ? (
            <details>
              <summary>Allergens ({d.allergens.length})</summary>
              {d.allergens.map((a) => a.replaceAll("_", " ")).join(", ")}
            </details>
          ) : (
            <small className="no-allergen">No declared allergens</small>
          )}
          {inCart && (
            <button disabled={waiting} onClick={() => change(d, -qty)}>
              Remove · ₹{qty * d.price}
            </button>
          )}
        </div>
        <section>
          {qty > 0 && (
            <>
              <button
                disabled={waiting}
                aria-label={"Decrease " + d.name}
                onClick={() => change(d, -1)}
              >
                <Minus />
              </button>
              {qty}
            </>
          )}
          <button
            disabled={waiting || blocked}
            aria-label={"Add " + d.name}
            onClick={() => change(d, 1)}
          >
            {qty ? "" : "Add"}
            <Plus />
          </button>
        </section>
      </article>
    );
  }
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);
  const hour = new Date().getHours();
  const error = err && (
    <aside role="alert">
      {err}
      <button aria-label="Dismiss error" onClick={() => E("")}>
        <X />
      </button>
    </aside>
  );
  const safety = (
    <>
      {unverified && (
        <aside role="alert">
          Cart status unavailable.{" "}
          <button
            onClick={() => {
              E("");
              reconcile(!profile);
            }}
          >
            Refresh status
          </button>
        </aside>
      )}
      {permissions.safetyHold && (
        <aside role="alert">
          Ordering paused. Please clarify in chat with “Confirm allergies”
          followed by your complete allergy list. If your allergen is
          unsupported, avoid ordering.
        </aside>
      )}
      {!!cart.warnings?.length && (
        <aside role="alert">{cart.warnings.join(" ")}</aside>
      )}
      {!!unsaved.length && (
        <aside className="safe-note">
          <div>
            Active allergy protection ·{" "}
            {unsaved.map((a) => a.replaceAll("_", " ")).join(", ")}. Your saved
            profile has not changed.
            <button
              disabled={waiting}
              onClick={() =>
                run(() =>
                  savePreferences({
                    ...profile,
                    allergens: [...profile.allergens, ...unsaved],
                  }),
                )
              }
            >
              Save allergies to profile
            </button>
          </div>
        </aside>
      )}
    </>
  );
  const account = email ? (
    <button
      onClick={() =>
        run(async () => {
          await api("auth/logout", {});
          broadcast("account");
          location.reload();
        })
      }
    >
      Sign out · {email}
    </button>
  ) : (
    <form
      className="prefs"
      onSubmit={(e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target));
        const action = e.nativeEvent.submitter.value;
        run(async () => {
          await api("auth/" + action, { ...data, profile });
          broadcast("account");
          location.reload();
        });
      }}
    >
      <h3>Save an account</h3>
      <small>Guest carts and orders stay separate.</small>
      <input
        type="email"
        name="email"
        required
        placeholder="Email"
        autoComplete="email"
      />
      <input
        name="password"
        type="password"
        minLength={10}
        required
        placeholder="Password · 10 characters minimum"
      />
      <section>
        <button value="login">Sign in</button>
        <button value="signup">Create account</button>
      </section>
    </form>
  );
  const composer = (
    <div className="composer">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <textarea
          ref={composerInput}
          aria-label="Message Genie"
          rows="1"
          value={text}
          maxLength="600"
          onChange={(e) => {
            T(e.target.value);
            A(false);
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              ask(text);
            }
          }}
          placeholder="Ask Genie anything or tell me what you’re craving…"
        />
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          style={{ display: "none" }}
          onChange={handleImageSelect}
        />
        <button
          type="button"
          className="round"
          aria-label="Add food photo"
          title="Ask about a food photo"
          onClick={() => fileInput.current?.click()}
        >
          <Camera />
        </button>
        <button
          type="button"
          className="round"
          aria-label="Voice input"
          title="Voice input"
          onClick={listen}
        >
          <Mic />
        </button>
        <button
          className="orange round"
          disabled={!busy && (!profile || unverified || writing)}
          aria-label={busy ? "Stop" : "Send"}
          type={busy ? "button" : "submit"}
          onClick={busy ? () => stop.current.abort() : undefined}
        >
          {busy ? <Square /> : <ArrowUp />}
        </button>
      </form>
      {attachment && (
        <div className="photo-chip">
          <img src={attachment.previewUrl} alt="Selected food photo" />
          <small>{attachment.name}</small>
          <button
            type="button"
            aria-label="Remove photo"
            onClick={() => setAttachment(null)}
          >
            <X />
          </button>
        </div>
      )}
      {voice && (
        <button
          className="voice"
          onClick={() => {
            silence();
            mic.current?.abort();
          }}
        >
          <Genie />
          <Square />
          {voice} · Stop
        </button>
      )}
      {!panel && safety}
      {!panel && notice && (
        <aside role="status">
          {notice}
          <button aria-label="Dismiss" onClick={() => setNotice("")}>
            <X />
          </button>
        </aside>
      )}
      {!panel && repeat && uncertain && (
        <aside role="alert">
          <div>
            Check your cart before repeating “{uncertain.query}”. This will be a
            new action.
            <section>
              <button
                onClick={() => {
                  setRepeat(false);
                  T("");
                }}
              >
                Keep cart
              </button>
              <button
                disabled={waiting}
                onClick={() => ask(uncertain.query, true)}
              >
                Repeat action
              </button>
            </section>
          </div>
        </aside>
      )}
      {!panel && switchPrompt}
      {!panel && error}
    </div>
  );
  return (
    <>
      <header>
        <nav>
          <button className="logo" disabled={busy || writing} onClick={reset}>
            <Genie />
            Twiggy <em>Genie</em>
          </button>
          <button className="location" onClick={() => open("Delivery")}>
            <MapPin />
            {profile?.city || "Location"}
            <ChevronDown />
          </button>
          <div className="links">
            <button onClick={() => open("Explore")}>
              <Compass />
              Explore
            </button>
            <button onClick={() => open("Orders")}>
              <ReceiptText />
              Orders
            </button>
            <button onClick={() => open("Cart")}>
              <ShoppingBag />
              Cart <b>{count}</b>
            </button>
          </div>
          <button
            className="round"
            aria-label="Profile"
            onClick={() => open("Profile")}
          >
            {name ? name[0] : <UserRound />}
          </button>
        </nav>
      </header>
      {!messages.length ? (
        <main>
          <Genie />
          <p>
            Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}
            {name ? ", " + name : ""}!
          </p>
          <h1>
            What are you <em>craving</em> today?
          </h1>
          {composer}
          <div className="label">
            <Sparkles />
            {mealInfo?.mealLabel
              ? `${mealInfo.mealLabel} ideas for you`
              : "Ideas for you"}
            {mealInfo?.weather?.label && (
              <span className="weather-pill" title="Live Open-Meteo weather">
                {mealInfo.weather.label}
              </span>
            )}
          </div>
          <div className="grid">
            {(mealInfo?.quickActions?.length
              ? mealInfo.quickActions.map((a) => [a.label, a.img, a.query])
              : defaultGroups
            ).map(([g, img, q]) => (
              <button key={g} onClick={() => ask(q || g)}>
                <img src={"/" + img + ".jpg"} alt="" />
                <ArrowUpRight />
                <strong>{g}</strong>
              </button>
            ))}
          </div>
          <footer>Demo menu · Simulated delivery</footer>
        </main>
      ) : (
        <div className="thread">
          <button disabled={busy || writing} onClick={reset}>
            <MessageCircle />
            New chat
          </button>
          <div
            role="log"
            aria-label="Conversation"
            aria-live="polite"
            aria-relevant="additions"
          >
            {messages.map((m, i) =>
              m.user ? (
                <div className="user" key={i}>
                  {m.previewUrl && (
                    <img className="msg-photo" src={m.previewUrl} alt="Uploaded food" />
                  )}
                  {m.user}
                </div>
              ) : (
                <div className="answer" key={i}>
                  <Genie />
                  <div>
                    {renderText(m.text)}
                    {m.filters && formatFilters(m.filters).length > 0 && (
                      <div className="filter-pills" aria-label="Active filters">
                        {formatFilters(m.filters).map((pill, pk) => (
                          <span className="filter-pill" key={pk}>
                            {pill}
                          </span>
                        ))}
                      </div>
                    )}
                    {m.options?.length > 0 && (() => {
                      const showAll = Boolean(expandedCards[i]);
                      const visibleOpts = showAll ? m.options : m.options.slice(0, 4);
                      const hiddenCount = m.options.length - visibleOpts.length;
                      return (
                        <>
                          {visibleOpts.map((d, idx) => card(d, false, d.position ?? idx + 1))}
                          {hiddenCount > 0 && (
                            <button
                              type="button"
                              className="show-more-btn"
                              onClick={() =>
                                setExpandedCards((prev) => ({ ...prev, [i]: true }))
                              }
                            >
                              Show {hiddenCount} more option{hiddenCount === 1 ? "" : "s"}
                            </button>
                          )}
                        </>
                      );
                    })()}
                    {m.order && (
                      <OrderTrackerCard
                        order={m.order}
                        waiting={waiting}
                        onCancel={(ord) =>
                          run(async () => {
                            if (
                              confirm(
                                "Cancel order " +
                                  ord.order_id.slice(0, 8) +
                                  " for ₹" +
                                  ord.total +
                                  "?",
                              )
                            ) {
                              await api("orders/" + ord.order_id + "/cancel", {});
                              broadcast("cart");
                              await reconcile();
                            }
                          })
                        }
                      />
                    )}
                    {m.trace && <TracePanel trace={m.trace} />}
                    <button
                      aria-label="Read aloud"
                      onClick={() => speak(m.text)}
                    >
                      <Volume2 />
                    </button>
                  </div>
                </div>
              ),
            )}
          </div>
          {busy && (
            <div className="answer" role="status">
              <Genie />
              <div>
                {streamingText || "Thinking…"}
                <TracePanel trace={streamingTrace} live={true} />
              </div>
            </div>
          )}
          <div ref={end} />
          <div className="dock">
            {count > 0 && (
              <button onClick={() => open("Cart")}>
                <ShoppingBag />
                {count} in cart · ₹{cart.total}
              </button>
            )}
            {composer}
          </div>
        </div>
      )}
      {panel && (
        <dialog
          ref={dialog}
          data-panel={panel}
          aria-labelledby="drawer-title"
          onCancel={(e) => {
            e.preventDefault();
            open("");
          }}
        >
          <div className="title">
            <h2 id="drawer-title">{panel}</h2>
            <button aria-label="Close" onClick={() => open("")}>
              <X />
            </button>
          </div>
          {error}
          {safety}
          {switchPrompt}
          {panel === "Cart" && undo && (
            <button
              disabled={waiting || blocked}
              onClick={() =>
                run(async () => {
                  const r = await api("chat", message("undo"));
                  if (r.cart) {
                    installCart(r.cart);
                    broadcast("cart");
                  } else E(r.text);
                  U(false);
                  invalidateReview();
                })
              }
            >
              Undo last change
            </button>
          )}
          {panel === "Explore" ? (
            <>
              <input
                placeholder="Search dishes and restaurants"
                value={query}
                onChange={(e) => Q(e.target.value)}
              />
              <section className="filters">
                <select
                  aria-label="Delivery time"
                  value={eta}
                  onChange={(e) => Eta(+e.target.value)}
                >
                  {[120, 20, 30, 45].map((v) => (
                    <option key={v} value={v}>
                      {v === 120 ? "Any time" : v + " min"}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(e) => Sort(e.target.value)}
                >
                  {["Recommended", "Fastest", "Lowest price"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="Max price"
                  value={limit}
                  onChange={(e) => Limit(+e.target.value)}
                >
                  {[100000, 100, 200, 300].map((v) => (
                    <option value={v} key={v}>
                      {v === 100000 ? "All prices" : "Up to ₹" + v}
                    </option>
                  ))}
                </select>
              </section>
              <button
                onClick={() => {
                  open("");
                  ask(
                    "Show me " +
                      (query.trim() || "meals") +
                      (limit < 100000 ? " under ₹" + limit : ""),
                  );
                }}
              >
                <Sparkles />
                Ask Genie
              </button>
              {menuState === "failed" && (
                <button
                  onClick={() => {
                    E("");
                    refreshMenu((v) => v + 1);
                  }}
                >
                  Retry menu
                </button>
              )}
              {menuState === "loading" &&
                !unverified &&
                !permissions.safetyHold && (
                  <p role="status">Checking preferences…</p>
                )}
              {menuState === "ready" && visible.map((d) => card(d))}
              {menuState === "ready" && !visible.length && "No dishes found."}
            </>
          ) : panel === "Cart" ? (
            count ? (
              <>
                {cart.items.map((d) => card(d, true))}
                <h3>
                  Total ₹{cart.total} · {cart.eta_minutes} min
                </h3>
                <p>
                  {cart.address}, {cart.city}
                </p>
                <button
                  disabled={waiting || blocked}
                  className="orange wide"
                  onClick={() =>
                    run(async () => {
                      if (!preview || preview.requires_extra_confirmation) {
                        const generation = reviewGeneration.current;
                        const review = await api("orders/preview", {
                          revision: cart.revision,
                          acknowledge_high_value: preview?.confirmation_id,
                        });
                        broadcast("review");
                        if (
                          generation === reviewGeneration.current &&
                          review.revision === current.current.revision
                        )
                          V(review);
                        return;
                      }
                      const placedOrder = await api("orders", {
                        confirmation_id: preview.confirmation_id,
                      });
                      broadcast("cart");
                      await reconcile();
                      U(false);
                      try {
                        const prevIds = JSON.parse(sessionStorage.getItem("twiggy-chat-orders") || "[]");
                        sessionStorage.setItem(
                          "twiggy-chat-orders",
                          JSON.stringify([...new Set([...prevIds, placedOrder.order_id])].slice(-5)),
                        );
                      } catch {}
                      // G3: Push live order tracker directly into the chat thread
                      M((ms) => [
                        ...ms,
                        {
                          kind: "order",
                          text:
                            "Demo order #" +
                            placedOrder.order_id.slice(0, 8) +
                            " placed! Tracking live updates right here:",
                          order: placedOrder,
                          trace: [
                            { name: "preview_order", summary: "₹" + placedOrder.total, status: "success" },
                            { name: "place_order", summary: placedOrder.status, status: "success" },
                          ],
                        },
                      ]);
                      open("");
                    }, !!preview && !preview.requires_extra_confirmation)
                  }
                >
                  {!preview
                    ? "Review order"
                    : preview.requires_extra_confirmation
                      ? "Approve over ₹2,000 · Step 1 of 2"
                      : "Confirm demo order · ₹" + cart.total}
                </button>
              </>
            ) : (
              <p>Your cart is empty.</p>
            )
          ) : panel === "Orders" ? (
            orders.length ? (
              orders.map((o) => (
                <article key={o.order_id}>
                  <div>
                    <small>
                      Order {o.order_id.slice(0, 8)} ·{" "}
                      {new Date(o.created_at).toLocaleString()}
                    </small>
                    <h3>
                      {o.status.replaceAll("_", " ")} · ₹{o.total}
                    </h3>
                    {o.items.map((i) => i.quantity + " × " + i.name).join(", ")}
                    {["PLACED", "ACCEPTED"].includes(o.status) && (
                      <button
                        onClick={() =>
                          run(async () => {
                            if (
                              confirm(
                                "Cancel order " +
                                  o.order_id.slice(0, 8) +
                                  " for ₹" +
                                  o.total +
                                  "?",
                              )
                            ) {
                              await api("orders/" + o.order_id + "/cancel", {});
                              broadcast("cart");
                              await reconcile();
                            }
                          })
                        }
                      >
                        Cancel order
                      </button>
                    )}
                  </div>
                </article>
              ))
            ) : (
              "No orders yet."
            )
          ) : (
            profile && (
              <form
                className="prefs"
                key={current.current.profileVersion}
                onSubmit={(e) => {
                  e.preventDefault();
                  const { name, budget, allergens, ...rest } =
                    Object.fromEntries(new FormData(e.target));
                  run(async () => {
                    await savePreferences(
                      {
                        ...rest,
                        budget: +budget,
                        allergens: allergens
                          .split(",")
                          .map((a) => a.trim())
                          .filter(Boolean),
                      },
                      () => {
                        N(name);
                        try {
                          localStorage.setItem("name", name);
                        } catch {}
                      },
                    );
                  });
                }}
              >
                <label>
                  First name on this device
                  <input name="name" defaultValue={name} />
                </label>
                <label>
                  City
                  <select name="city" defaultValue={profile.city}>
                    {cities.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Address
                  <input
                    required
                    name="address"
                    defaultValue={profile.address}
                  />
                </label>
                <label>
                  Diet
                  <select name="diet" defaultValue={profile.diet}>
                    {["veg", "nonveg", "jain", "eggetarian"].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Allergies, comma separated
                  <input
                    name="allergens"
                    defaultValue={profile.allergens.join(", ")}
                  />
                </label>
                <label>
                  Budget ₹
                  <input
                    type="number"
                    required
                    min="1"
                    name="budget"
                    defaultValue={profile.budget}
                  />
                </label>
                <label>
                  Voice
                  <select value={lang} onChange={(e) => L(e.target.value)}>
                    {["en-IN", "hi-IN", "te-IN", "ta-IN"].map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    silence();
                    S(!mute);
                  }}
                >
                  {mute ? <VolumeX /> : <Volume2 />}
                  {mute ? "Unmute" : "Mute"}
                </button>
                <button disabled={waiting} className="orange wide">
                  Save preferences
                </button>
              </form>
            )
          )}
          {panel === "Profile" && account}
        </dialog>
      )}
    </>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
