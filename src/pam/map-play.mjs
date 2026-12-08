/*
@map-audio/play 0.1.0, the play interface's client, copied by scripts/sync-map-play.mjs.
SPDX-License-Identifier: MIT

MIT License

Copyright (c) 2026 INCE.io ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
var PLAY_CHANNEL = "map-play-v1";
var PLAY_PROTOCOL_VERSION = 1;
var PLAY_NEW_SENDER_FIELD = "newSender";
var PLAY_REQUEST_KINDS = ["ping", "hello", "events", "flush", "getTransport", "loadPreset", "bye"];
var PLAY_EVENT_TYPES = ["note", "param", "ramp", "mute", "solo", "variation", "transport"];
var PLAY_TRANSPORT_ACTIONS = ["play", "pause", "stop", "seek"];
var PLAY_REFUSAL_CODES = [
  "invalid_message",
  "unknown_kind",
  "unsupported_version",
  "access_denied",
  "not_connected",
  "engine_unavailable",
  "audio-blocked",
  "rate_limited",
  "limit_exceeded",
  "invalid_event",
  "unknown_cell",
  "cell_not_armed",
  "cell_not_pitched",
  "cell_shares_trigger",
  "unknown_parameter",
  "parameter_not_continuous",
  "out_of_range",
  "variation_empty",
  "too_late",
  "too_far_ahead",
  "unknown_preset",
  "load_failed"
];
var playRefusal = (code, message, detail = {}) => ({ ...detail, code, message });
var PLAY_NOTICE_KINDS = ["ready", "status", "preset"];
var MAX_ID_CHARS = 64;
var MAX_NAME_CHARS = 64;
var MAX_SLUG_CHARS = 128;
var MAX_PARAM_ID_CHARS = 128;
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);
var isText = (value, max) => typeof value === "string" && value.length > 0 && value.length <= max;
var isMessageId = (value) => isFiniteNumber(value) || isText(value, MAX_ID_CHARS);
var invalid = (message, detail) => playRefusal("invalid_event", message, detail);
function onlyKeys(event, allowed) {
  const extra = Object.keys(event).find((key) => !allowed.includes(key));
  return extra === void 0 ? null : invalid(`unknown field "${extra}" on a ${String(event.type)} event`, { field: extra });
}
var EVENT_FIELDS = {
  note: ["type", "time", "cell", "note", "velocity", "duration"],
  param: ["type", "time", "paramId", "value"],
  ramp: ["type", "time", "paramId", "from", "to", "duration"],
  mute: ["type", "time", "cell", "on"],
  solo: ["type", "time", "cell", "on"],
  variation: ["type", "time", "index", "sync"],
  transport: ["type", "time", "action", "ppqPosition", "bpm"]
};
function playEventShapeRefusal(event) {
  if (!isRecord(event)) return invalid("an event is an object");
  const type = PLAY_EVENT_TYPES.find((known) => known === event.type);
  if (!type) return invalid(`type is one of ${PLAY_EVENT_TYPES.join(", ")}`, { type: event.type });
  if (event.time !== void 0 && !(isFiniteNumber(event.time) && event.time >= 0)) return invalid("time is milliseconds on the shared clock, or absent for now");
  const extra = onlyKeys(event, EVENT_FIELDS[type]);
  if (extra) return extra;
  switch (type) {
    case "note":
      if (!Number.isInteger(event.cell)) return invalid("cell is a whole number from 1");
      if (event.note !== void 0 && !(Number.isInteger(event.note) && Number(event.note) >= 0 && Number(event.note) <= 127)) return invalid("note is a MIDI note number, 0 to 127");
      if (event.velocity !== void 0 && !(isFiniteNumber(event.velocity) && event.velocity > 0 && event.velocity <= 1)) return invalid("velocity is above 0 and at most 1");
      if (!(isFiniteNumber(event.duration) && event.duration > 0)) return invalid("duration is milliseconds above 0");
      return null;
    case "param":
      if (!isText(event.paramId, MAX_PARAM_ID_CHARS)) return invalid("paramId is a parameter id");
      if (!isFiniteNumber(event.value)) return invalid("value is a finite number");
      return null;
    case "ramp":
      if (!isText(event.paramId, MAX_PARAM_ID_CHARS)) return invalid("paramId is a parameter id");
      if (event.from !== void 0 && !isFiniteNumber(event.from)) return invalid("from is a finite number, or absent for the current value");
      if (!isFiniteNumber(event.to)) return invalid("to is a finite number");
      if (!(isFiniteNumber(event.duration) && event.duration > 0)) return invalid("duration is milliseconds above 0");
      return null;
    case "mute":
    case "solo":
      if (!Number.isInteger(event.cell)) return invalid("cell is a whole number from 1");
      if (typeof event.on !== "boolean") return invalid("on is true or false");
      return null;
    case "variation":
      if (!(Number.isInteger(event.index) && Number(event.index) >= 0)) return invalid("index is a 0-based variation slot");
      if (event.sync !== void 0 && typeof event.sync !== "boolean") return invalid("sync is true or false");
      return null;
    case "transport": {
      if (!PLAY_TRANSPORT_ACTIONS.some((action) => action === event.action)) return invalid(`action is one of ${PLAY_TRANSPORT_ACTIONS.join(", ")}`, { action: event.action });
      const seeks = event.action === "seek";
      if (seeks !== (event.ppqPosition !== void 0)) return invalid("ppqPosition goes with seek, and only with seek");
      if (seeks && !(isFiniteNumber(event.ppqPosition) && event.ppqPosition >= 0)) return invalid("ppqPosition is quarter notes from the start, 0 or more");
      if (event.bpm !== void 0 && !(isFiniteNumber(event.bpm) && event.bpm > 0)) return invalid("bpm is a tempo above 0");
      return null;
    }
  }
}
function parsePlayRequest(data) {
  if (!isRecord(data) || data.channel !== PLAY_CHANNEL) return null;
  const id = isMessageId(data.id) ? data.id : null;
  const refuse = (code, message, detail) => ({ ok: false, id, error: playRefusal(code, message, detail) });
  if (id === null) return refuse("invalid_message", `id is a number, or a string of at most ${MAX_ID_CHARS} characters`);
  const kind = PLAY_REQUEST_KINDS.find((known) => known === data.kind);
  if (!kind) return refuse("unknown_kind", `kind is one of ${PLAY_REQUEST_KINDS.join(", ")}`, { kind: data.kind });
  const base = { channel: PLAY_CHANNEL, id };
  switch (kind) {
    case "hello":
      if (!Number.isInteger(data.protocol)) return refuse("invalid_message", "hello names the protocol version it speaks");
      if (data.protocol !== PLAY_PROTOCOL_VERSION) return refuse("unsupported_version", `this receiver speaks protocol ${PLAY_PROTOCOL_VERSION}`, { protocol: PLAY_PROTOCOL_VERSION });
      if (!isText(data.name, MAX_NAME_CHARS)) return refuse("invalid_message", `hello carries the sender's name, at most ${MAX_NAME_CHARS} characters`);
      return { ok: true, request: { ...base, kind, protocol: PLAY_PROTOCOL_VERSION, name: data.name } };
    case "events":
      if (!Array.isArray(data.events) || data.events.length === 0) return refuse("invalid_message", "events is a list with at least one event");
      return { ok: true, request: { ...base, kind, events: data.events } };
    case "loadPreset":
      if (!isText(data.slug, MAX_SLUG_CHARS)) return refuse("invalid_message", "loadPreset names a preset by its slug");
      return { ok: true, request: { ...base, kind, slug: data.slug } };
    case "ping":
    case "flush":
    case "getTransport":
    case "bye":
      return { ok: true, request: { ...base, kind } };
  }
}
var playCellOf = ({ cell, armed, pitched, rootNote, noteMin, noteMax }) => ({ cell, armed, pitched, rootNote, noteMin, noteMax });
var answers = (cell, channel, note) => cell.armed && cell.channel === channel && (cell.pitched ? note >= cell.noteMin && note <= cell.noteMax : note === cell.triggerNote);
function playNoteTrigger(cells, event) {
  const target = cells.find((cell) => cell.cell === event.cell);
  if (!target) return playRefusal("unknown_cell", `this receiver has cells 1 to ${cells.length}`, { cell: event.cell, cells: cells.length });
  if (!target.armed) return playRefusal("cell_not_armed", `cell ${target.cell} is not armed, so it takes no notes from outside`, { cell: target.cell });
  if (!target.pitched && event.note !== void 0) return playRefusal("cell_not_pitched", `cell ${target.cell} plays one sound at one pitch: leave note out`, { cell: target.cell });
  const note = target.pitched ? event.note ?? target.rootNote : target.triggerNote;
  if (target.pitched && (note < target.noteMin || note > target.noteMax)) {
    return playRefusal("out_of_range", `cell ${target.cell} plays notes ${target.noteMin} to ${target.noteMax}`, { cell: target.cell, min: target.noteMin, max: target.noteMax });
  }
  const other = cells.find((cell) => cell.cell !== target.cell && answers(cell, target.channel, note));
  if (other) {
    return playRefusal(
      "cell_shares_trigger",
      `cell ${other.cell} answers the same note as cell ${target.cell}: give the cells their own MIDI channels in the preset`,
      { cell: target.cell, otherCell: other.cell }
    );
  }
  return { channel: target.channel, note };
}
var outOfRange = (what, min, max, detail = {}) => playRefusal("out_of_range", `${what} is from ${min} to ${max}`, { ...detail, min, max });
function playEventRefusal(event, admission) {
  const { now, leadMs, limits } = admission;
  if (event.time !== void 0) {
    const early = event.time - now;
    if (early < leadMs) return playRefusal("too_late", `this event had to arrive ${leadMs} ms before its time`, { lateByMs: Math.ceil(leadMs - early), leadMs });
    if (early > limits.lookaheadMs) return playRefusal("too_far_ahead", `an event's time is at most ${limits.lookaheadMs} ms ahead`, { lookaheadMs: limits.lookaheadMs });
  }
  switch (event.type) {
    case "note":
      return event.duration > limits.noteDurationMs ? outOfRange("duration", 0, limits.noteDurationMs) : null;
    case "param":
    case "ramp": {
      const range = admission.parameter(event.paramId);
      if (!range) return playRefusal("unknown_parameter", `this receiver has no parameter "${event.paramId}"`, { paramId: event.paramId });
      const values = event.type === "param" ? [event.value] : [event.to, ...event.from === void 0 ? [] : [event.from]];
      if (values.some((value) => value < range.min || value > range.max)) return outOfRange(event.paramId, range.min, range.max, { paramId: event.paramId });
      if (event.type === "param") return null;
      if (!range.continuous) return playRefusal("parameter_not_continuous", `"${event.paramId}" is a switch or a choice: set it with a param event`, { paramId: event.paramId });
      return event.duration > limits.rampDurationMs ? outOfRange("duration", 0, limits.rampDurationMs) : null;
    }
    case "mute":
    case "solo":
      return event.cell < 1 || event.cell > admission.cells ? playRefusal("unknown_cell", `this receiver has cells 1 to ${admission.cells}`, { cell: event.cell, cells: admission.cells }) : null;
    case "variation":
      return event.index >= admission.variations ? outOfRange("index", 0, admission.variations - 1) : null;
    case "transport":
      return event.bpm !== void 0 && (event.bpm < limits.bpmMin || event.bpm > limits.bpmMax) ? outOfRange("bpm", limits.bpmMin, limits.bpmMax) : null;
  }
}

var PLAY_SIGNAL_BASE = "/api/play/v1/rooms";
var PLAY_SIGNAL_PARTS = ["offer", "answer"];
var PLAY_MESSAGE_MAX_BYTES = 2e5;
var encoder = new TextEncoder();
var playMessageFits = (text) => text.length * 3 <= PLAY_MESSAGE_MAX_BYTES || text.length <= PLAY_MESSAGE_MAX_BYTES && encoder.encode(text).length <= PLAY_MESSAGE_MAX_BYTES;
var ROOM_BYTES = 16;
var ROOM = /^[A-Za-z0-9_-]{22,64}$/;
var isPlayRoom = (value) => typeof value === "string" && ROOM.test(value);
function newPlayRoom(fill) {
  const bytes = new Uint8Array(ROOM_BYTES);
  if (fill) fill(bytes);
  else crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
var PLAY_SDP_MAX_BYTES = 8e3;
var PLAY_OFFER_TTL_MS = 10 * 6e4;
var PLAY_ANSWER_TTL_MS = 2 * 6e4;
var PLAY_WAIT_MAX_S = 25;
var PLAY_ARMED_MS = 15 * 6e4;
var PLAY_CONNECT_MS = 15e3;
var PLAY_SIGNAL_ERRORS = ["invalid_request", "too_large", "forbidden", "not_found", "stale_offer", "pairing_off"];
var playWaitSeconds = (asked) => Math.max(0, Math.min(PLAY_WAIT_MAX_S, Math.floor(Number(asked)) || 0));
function playSignalUrl(origin, room, part, waitSeconds) {
  const url = `${origin}${PLAY_SIGNAL_BASE}/${room}/${part}`;
  return waitSeconds === void 0 ? url : `${url}?wait=${playWaitSeconds(waitSeconds)}`;
}
function parsePlaySdp(body) {
  if (encoder.encode(body).length > PLAY_SDP_MAX_BYTES) return "too_large";
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return "invalid_request";
  }
  if (typeof parsed !== "object" || parsed === null) return "invalid_request";
  const { sdp, offer } = parsed;
  if (typeof sdp !== "string" || !sdp.startsWith("v=0")) return "invalid_request";
  return typeof offer === "string" ? { sdp, offer } : { sdp };
}

var WINDOW_CLOSED_POLL_MS = 1e3;
function windowPlayConnection(target, origin, scope = window) {
  return {
    post(message) {
      if (target.closed) throw new PlayClosed();
      target.postMessage(message, origin);
    },
    listen(onMessage, onClose) {
      const heard = (event) => {
        if (event.origin === origin && event.source === target) onMessage(event.data);
      };
      scope.addEventListener("message", heard);
      const watch = setInterval(() => {
        if (!target.closed) return;
        clearInterval(watch);
        onClose();
      }, WINDOW_CLOSED_POLL_MS);
      return () => {
        scope.removeEventListener("message", heard);
        clearInterval(watch);
      };
    }
  };
}
function channelPlayConnection(channel, close = () => {
  channel.close();
}) {
  return {
    post(message) {
      const text = JSON.stringify(message);
      if (!playMessageFits(text)) throw new RangeError(`a play message is at most ${PLAY_MESSAGE_MAX_BYTES} bytes`);
      channel.send(text);
    },
    listen(onMessage, onClose) {
      const heard = ({ data }) => {
        if (typeof data !== "string") return;
        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          return;
        }
        onMessage(parsed);
      };
      channel.addEventListener("message", heard);
      channel.addEventListener("close", onClose);
      return () => {
        channel.removeEventListener("message", heard);
        channel.removeEventListener("close", onClose);
      };
    },
    close
  };
}
var playNow = () => performance.timeOrigin + performance.now();
var PlayRefused = class extends Error {
  code;
  refusal;
  constructor(refusal) {
    super(refusal.message);
    this.name = "PlayRefused";
    this.code = refusal.code;
    this.refusal = refusal;
  }
};
var PlayClosed = class extends Error {
  constructor() {
    super("the play connection closed before an answer came");
    this.name = "PlayClosed";
  }
};
var isRecord2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function refusalOf(error) {
  if (isRecord2(error) && typeof error.code === "string") return { ...error, code: error.code, message: typeof error.message === "string" ? error.message : error.code };
  return { code: "invalid_message", message: "the receiver refused without saying why" };
}
function createPlaySender(transport, options = {}) {
  let lastId = 0;
  let closed = false;
  const waiting = /* @__PURE__ */ new Map();
  const close = () => {
    if (closed) return;
    closed = true;
    stop();
    for (const { reject } of waiting.values()) reject(new PlayClosed());
    waiting.clear();
    transport.close?.();
  };
  const stop = transport.listen((data) => {
    if (!isRecord2(data) || data.channel !== PLAY_CHANNEL) return;
    if (data.kind === "ack") {
      const { id } = data;
      if (typeof id !== "number") return;
      const sent = waiting.get(id);
      if (!sent) return;
      waiting.delete(id);
      if (data.ok === true) sent.resolve(data.result);
      else sent.reject(new PlayRefused(refusalOf(data.error)));
    } else if (PLAY_NOTICE_KINDS.some((known) => known === data.kind)) options.onNotice?.(data);
  }, close);
  const ask = (request) => new Promise((resolve, reject) => {
    if (closed) {
      reject(new PlayClosed());
      return;
    }
    const id = ++lastId;
    waiting.set(id, { resolve, reject });
    try {
      transport.post({ ...request, channel: PLAY_CHANNEL, id });
    } catch (error) {
      waiting.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
  return {
    ping: () => ask({ kind: "ping" }),
    hello: (name) => ask({ kind: "hello", protocol: PLAY_PROTOCOL_VERSION, name }),
    events: (events) => ask({ kind: "events", events }),
    flush: () => ask({ kind: "flush" }),
    getTransport: () => ask({ kind: "getTransport" }),
    loadPreset: (slug) => ask({ kind: "loadPreset", slug }),
    bye: () => ask({ kind: "bye" }),
    close
  };
}

var gathered = (pc, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) {
    reject(signal.reason);
    return;
  }
  if (pc.iceGatheringState === "complete") {
    resolve();
    return;
  }
  const done = new AbortController();
  pc.addEventListener("icegatheringstatechange", () => {
    if (pc.iceGatheringState === "complete") {
      done.abort();
      resolve();
    }
  }, { signal: done.signal });
  signal?.addEventListener("abort", () => {
    done.abort();
    reject(signal.reason);
  }, { signal: done.signal });
});
var drop = (pc) => {
  try {
    pc?.close();
  } catch {
  }
};
function createPlayPairing(options) {
  const { room, base = "", onState, labels = [PLAY_CHANNEL] } = options;
  const request = options.fetch ?? ((input, init) => fetch(input, init));
  const connect = options.connection ?? (() => new RTCPeerConnection());
  const now = options.now ?? (() => Date.now());
  let stopped = false;
  let open = null;
  let pending = null;
  let waiting = null;
  let offers = 0;
  let answeredAt = 0;
  let answeredOffer = "";
  let listening = false;
  async function answer(sdp, origin, offerId) {
    drop(pending);
    const pc = connect();
    pending = pc;
    const first = offers++ === 0;
    pc.addEventListener("datachannel", ({ channel }) => {
      if (!labels.includes(channel.label)) {
        channel.close();
        return;
      }
      const sender = {
        origin: origin || "a program that named no origin",
        firstOffer: first,
        post: (message) => {
          if (channel.readyState === "open") channel.send(JSON.stringify(message));
        },
        close: () => drop(pc)
      };
      channel.addEventListener("open", () => {
        if (stopped || pending !== pc) {
          drop(pc);
          return;
        }
        pending = null;
        open = sender;
        waiting?.abort();
        onState("open");
      });
      channel.addEventListener("message", ({ data }) => {
        if (open !== sender || typeof data !== "string" || !playMessageFits(data)) return;
        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          return;
        }
        options.onMessage(sender, parsed);
      });
      channel.addEventListener("close", () => {
        if (open !== sender) return;
        open = null;
        options.onGone(sender);
        if (!stopped) void listen();
      });
    });
    pc.addEventListener("iceconnectionstatechange", () => {
      if (pc.iceConnectionState === "failed" && pending === pc) {
        pending = null;
        drop(pc);
        onState("failed");
      }
    });
    onState("answering");
    await pc.setRemoteDescription({ type: "offer", sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    const stored = await request(playSignalUrl(base, room, "answer"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sdp: pc.localDescription?.sdp ?? "", offer: offerId })
    });
    if (stored.status === 409) {
      offers--;
      if (pending === pc) pending = null;
      drop(pc);
      return;
    }
    if (!stored.ok) throw new Error(`the pairing endpoint answered ${stored.status}`);
    answeredAt = now();
    answeredOffer = offerId;
  }
  async function listen() {
    if (listening || stopped || open) return;
    listening = true;
    const until = now() + PLAY_ARMED_MS;
    onState("listening");
    try {
      while (!stopped && !open && now() < until) {
        waiting = new AbortController();
        const wait = pending ? Math.max(1, Math.min(PLAY_WAIT_MAX_S, Math.ceil((answeredAt + PLAY_CONNECT_MS - now()) / 1e3) + 1)) : PLAY_WAIT_MAX_S;
        const after = answeredOffer ? `&after=${encodeURIComponent(answeredOffer)}` : "";
        const response = await request(`${playSignalUrl(base, room, "offer", wait)}${after}`, { signal: waiting.signal });
        if (response.status === 200) {
          const offer = await response.json();
          await answer(
            typeof offer.sdp === "string" ? offer.sdp : "",
            typeof offer.origin === "string" ? offer.origin : "",
            typeof offer.offer === "string" ? offer.offer : ""
          ).catch((error) => {
            drop(pending);
            pending = null;
            throw error;
          });
        } else if (response.status === 503) {
          onState("off");
          return;
        } else if (response.status !== 204) {
          throw new Error(`the pairing endpoint answered ${response.status}`);
        } else if (pending && now() - answeredAt >= PLAY_CONNECT_MS) {
          drop(pending);
          pending = null;
          onState("failed");
        }
      }
      if (!stopped && !open) onState("idle");
    } catch (error) {
      if (!stopped && !open) {
        console.warn("[play] pairing stopped:", error);
        onState("failed");
      }
    } finally {
      listening = false;
      waiting = null;
    }
  }
  return {
    listen: () => {
      void listen();
    },
    stop() {
      stopped = true;
      waiting?.abort();
      drop(pending);
      open?.close?.();
    }
  };
}
var PlayPairingFailed = class extends Error {
  code;
  status;
  constructor(code, message, status) {
    super(message);
    this.name = "PlayPairingFailed";
    this.code = code;
    this.status = status;
  }
};
async function signalFailure(response) {
  const body = await response.json().catch(() => null);
  const code = PLAY_SIGNAL_ERRORS.find((known) => known === body?.error?.code) ?? "unexpected_answer";
  const said = typeof body?.error?.message === "string" ? `: ${body.error.message}` : "";
  return new PlayPairingFailed(code, `the pairing endpoint answered ${response.status}${said}`, response.status);
}
var pause = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) {
    reject(signal.reason);
    return;
  }
  const stop = () => {
    clearTimeout(timer);
    reject(signal?.reason);
  };
  const timer = setTimeout(() => {
    signal?.removeEventListener("abort", stop);
    resolve();
  }, ms);
  signal?.addEventListener("abort", stop, { once: true });
});
var opened = (pc, channel, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) {
    reject(signal.reason);
    return;
  }
  if (channel.readyState === "open") {
    resolve();
    return;
  }
  const done = new AbortController();
  const finish = (settle) => {
    clearTimeout(timer);
    done.abort();
    settle();
  };
  const blocked = () => {
    reject(new PlayPairingFailed("not_connected", "the browser or the network blocked a direct connection between the two tabs"));
  };
  const timer = setTimeout(() => {
    finish(blocked);
  }, PLAY_CONNECT_MS);
  channel.addEventListener("open", () => {
    finish(resolve);
  }, { signal: done.signal });
  pc.addEventListener("iceconnectionstatechange", () => {
    if (pc.iceConnectionState === "failed") finish(blocked);
  }, { signal: done.signal });
  signal?.addEventListener("abort", () => {
    finish(() => {
      reject(signal.reason);
    });
  }, { signal: done.signal });
});
async function pairPlaySender(options) {
  const { room, origin, signal } = options;
  const send = options.fetch ?? ((input, init) => fetch(input, init));
  const now = options.now ?? (() => Date.now());
  const pc = (options.connection ?? (() => new RTCPeerConnection()))();
  const request = async (url, init = {}) => {
    for (; ; ) {
      const response = await send(url, { ...init, signal });
      if (response.status !== 429) return response;
      await pause((Number(response.headers.get("Retry-After")) || 1) * 1e3, signal);
    }
  };
  try {
    const channel = pc.createDataChannel(PLAY_CHANNEL);
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc, signal);
    const stored = await request(playSignalUrl(origin, room, "offer"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sdp: pc.localDescription?.sdp ?? "" })
    });
    if (!stored.ok) throw await signalFailure(stored);
    const until = now() + PLAY_OFFER_TTL_MS;
    for (; ; ) {
      if (now() >= until) throw new PlayPairingFailed("no_answer", "no receiver answered the offer before it expired");
      const response = await request(playSignalUrl(origin, room, "answer", PLAY_WAIT_MAX_S));
      if (response.status === 204) continue;
      if (response.status !== 200) throw await signalFailure(response);
      const answer = await response.json().catch(() => null);
      if (typeof answer?.sdp !== "string") throw new PlayPairingFailed("unexpected_answer", "the pairing endpoint answered without a session description", 200);
      await pc.setRemoteDescription({ type: "answer", sdp: answer.sdp });
      break;
    }
    await opened(pc, channel, signal);
    return channelPlayConnection(channel, () => {
      drop(pc);
    });
  } catch (error) {
    drop(pc);
    throw error;
  }
}
export {
  PLAY_ANSWER_TTL_MS,
  PLAY_ARMED_MS,
  PLAY_CHANNEL,
  PLAY_CONNECT_MS,
  PLAY_EVENT_TYPES,
  PLAY_MESSAGE_MAX_BYTES,
  PLAY_NEW_SENDER_FIELD,
  PLAY_NOTICE_KINDS,
  PLAY_OFFER_TTL_MS,
  PLAY_PROTOCOL_VERSION,
  PLAY_REFUSAL_CODES,
  PLAY_REQUEST_KINDS,
  PLAY_SDP_MAX_BYTES,
  PLAY_SIGNAL_BASE,
  PLAY_SIGNAL_ERRORS,
  PLAY_SIGNAL_PARTS,
  PLAY_TRANSPORT_ACTIONS,
  PLAY_WAIT_MAX_S,
  PlayClosed,
  PlayPairingFailed,
  PlayRefused,
  channelPlayConnection,
  createPlayPairing,
  createPlaySender,
  isPlayRoom,
  newPlayRoom,
  pairPlaySender,
  parsePlayRequest,
  parsePlaySdp,
  playCellOf,
  playEventRefusal,
  playEventShapeRefusal,
  playMessageFits,
  playNoteTrigger,
  playNow,
  playRefusal,
  playSignalUrl,
  playWaitSeconds,
  windowPlayConnection
};
