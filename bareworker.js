/* Proxy Browser — Hardened BareMux v2.1.7 Worker (HTTP/2 header sanitization + transient reset retry) */
!function(){"use strict";
const postMsg = MessagePort.prototype.postMessage;
let canTransferStream = null;
const HOP_BY_HOP = new Set([
  "connection", "keep-alive", "proxy-connection", "transfer-encoding",
  "upgrade", "http2-settings", "proxy-authenticate", "proxy-authorization"
]);

function sanitizeHeaders(raw) {
  if (!raw || typeof raw !== "object") return raw;
  const out = {};
  const entries = raw instanceof Headers
    ? Array.from(raw.entries())
    : Array.isArray(raw)
      ? raw
      : Object.entries(raw);
  for (let i = 0; i < entries.length; i++) {
    const pair = entries[i];
    if (!pair || !pair[0]) continue;
    const k = String(pair[0]).trim();
    const kl = k.toLowerCase();
    if (!k || k.startsWith(":") || HOP_BY_HOP.has(kl)) continue;
    if (kl === "te" && String(pair[1] || "").toLowerCase() !== "trailers") continue;
    if (pair[1] === undefined || pair[1] === null) continue;
    out[k] = String(pair[1]);
  }
  return out;
}

function isRetryableH2Error(err) {
  const msg = String((err && (err.message || err)) || "");
  return /PROTOCOL_ERROR|Reset\(StreamId|GOAWAY|http2 error|connection closed|broken pipe|ECONNRESET|early eof|error code (?:7|28|35|52|55|56)\b|Could not connect to server|Empty reply from server|Recv failure/i.test(msg);
}

function supportsStreamTransfer() {
  if (canTransferStream !== null) return canTransferStream;
  const mc = new MessageChannel();
  const rs = new ReadableStream();
  try {
    postMsg.call(mc.port1, rs, [rs]);
    canTransferStream = true;
  } catch (_) {
    canTransferStream = false;
  }
  return canTransferStream;
}

function sendError(port, err, action) {
  console.error(`bare-mux error while processing '${action}':`, err);
  port.postMessage({ type: "error", error: err });
}

async function handleFetch(msg, port, transport) {
  const remoteUrl = new URL(msg.fetch.remote);
  const method = msg.fetch.method || "GET";
  const headers = sanitizeHeaders(msg.fetch.headers);
  const canRetry = /^(GET|HEAD|OPTIONS)$/i.test(method) && !msg.fetch.body;
  let resp;
  try {
    resp = await transport.request(remoteUrl, method, msg.fetch.body, headers, null);
  } catch (err) {
    if (canRetry && isRetryableH2Error(err)) {
      resp = await transport.request(remoteUrl, method, null, headers, null);
    } else {
      throw err;
    }
  }
  if (!supportsStreamTransfer() && resp.body instanceof ReadableStream) {
    const r = new Response(resp.body);
    resp.body = await r.arrayBuffer();
  }
  if (resp.body instanceof ReadableStream || resp.body instanceof ArrayBuffer) {
    postMsg.call(port, { type: "fetch", fetch: resp }, [resp.body]);
  } else {
    postMsg.call(port, { type: "fetch", fetch: resp });
  }
}

let activeTransport = null;
let transportName = "";

function noClientError() {
  return new Error("there are no bare clients", {
    cause: "No BareTransport was set. Try creating a BareMuxConnection and calling setTransport() or setManualTransport() on it before using BareClient."
  });
}

function forwardRemote(msg, port) {
  const target = activeTransport;
  const transfer = [port];
  if (msg.fetch && msg.fetch.body) transfer.push(msg.fetch.body);
  if (msg.websocket && msg.websocket.channel) transfer.push(msg.websocket.channel);
  postMsg.call(target, { message: msg, port }, transfer);
}

function attachPort(port) {
  port.onmessage = async (ev) => {
    const replyPort = ev.data.port;
    const msg = ev.data.message;
    if (msg.type === "ping") {
      postMsg.call(replyPort, { type: "pong" });
    } else if (msg.type === "set") {
      try {
        const AsyncFunction = (async function(){}).constructor;
        if (msg.client.function === "bare-mux-remote") {
          activeTransport = msg.client.args[0];
          transportName = `bare-mux-remote (${msg.client.args[1]})`;
        } else {
          const loader = new AsyncFunction(msg.client.function);
          const [TransportCtor, name] = await loader();
          activeTransport = new TransportCtor(...msg.client.args);
          transportName = name;
        }
        console.log("set transport to", activeTransport, transportName);
        postMsg.call(replyPort, { type: "set" });
      } catch (err) {
        sendError(replyPort, err, "set");
      }
    } else if (msg.type === "get") {
      replyPort.postMessage({ type: "get", name: transportName });
    } else if (msg.type === "fetch") {
      try {
        if (!activeTransport) throw noClientError();
        if (activeTransport instanceof MessagePort) return void forwardRemote(msg, replyPort);
        if (!activeTransport.ready) await activeTransport.init();
        await handleFetch(msg, replyPort, activeTransport);
      } catch (err) {
        sendError(replyPort, err, "fetch");
      }
    } else if (msg.type === "websocket") {
      try {
        if (!activeTransport) throw noClientError();
        if (activeTransport instanceof MessagePort) return void forwardRemote(msg, replyPort);
        if (!activeTransport.ready) await activeTransport.init();
        const [sendData, closeWs] = activeTransport.connect(
          new URL(msg.websocket.url),
          msg.websocket.protocols,
          sanitizeHeaders(msg.websocket.requestHeaders),
          (proto) => { postMsg.call(msg.websocket.channel, { type: "open", args: [proto] }); },
          (data) => {
            if (data instanceof ArrayBuffer) {
              postMsg.call(msg.websocket.channel, { type: "message", args: [data] }, [data]);
            } else {
              postMsg.call(msg.websocket.channel, { type: "message", args: [data] });
            }
          },
          (code, reason) => { postMsg.call(msg.websocket.channel, { type: "close", args: [code, reason] }); },
          (err) => { postMsg.call(msg.websocket.channel, { type: "error", args: [err] }); }
        );
        msg.websocket.channel.onmessage = (wEv) => {
          if (wEv.data.type === "data") sendData(wEv.data.data);
          else if (wEv.data.type === "close") closeWs(wEv.data.closeCode, wEv.data.closeReason);
        };
        postMsg.call(replyPort, { type: "websocket" });
      } catch (err) {
        sendError(replyPort, err, "websocket");
      }
    }
  };
}

new BroadcastChannel("bare-mux").postMessage({ type: "refreshPort" });
self.onconnect = (ev) => { attachPort(ev.ports[0]); };
console.debug("bare-mux: running v2.1.7 (hardened HTTP/2 + retry)");
}();
