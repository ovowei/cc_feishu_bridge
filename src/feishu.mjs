import * as Lark from "@larksuiteoapi/node-sdk";

let client = null;
let wsClient = null;
let storedAppId = null;
let storedAppSecret = null;

export function createClient(appId, appSecret) {
  storedAppId = appId;
  storedAppSecret = appSecret;
  client = new Lark.Client({
    appId,
    appSecret,
    appType: Lark.AppType.SelfBuild,
    domain: Lark.Domain.Feishu,
  });
  return client;
}

export function getClient() {
  if (!client) throw new Error("Feishu client not initialized");
  return client;
}

function splitText(text, maxLen) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + maxLen));
    i += maxLen;
  }
  return chunks;
}

export async function sendText(openId, text) {
  const c = getClient();
  const chunks = splitText(text, 3800);
  for (const chunk of chunks) {
    try {
      await c.im.message.create({
        params: { receive_id_type: "open_id" },
        data: {
          receive_id: openId,
          msg_type: "text",
          content: JSON.stringify({ text: chunk }),
        },
      });
    } catch (err) {
      console.error("[feishu] send failed:", err.message);
    }
  }
}

export function startReceiving(onMessage) {
  if (!storedAppId || !storedAppSecret) {
    throw new Error("Feishu client not initialized");
  }

  const eventDispatcher = new Lark.EventDispatcher({}).register({
    "im.message.receive_v1": (data) => {
      try {
        const msg = data.message;
        if (!msg || msg.message_type !== "text") return;

        const content = JSON.parse(msg.content);
        const senderId = data.sender?.sender_id?.open_id;
        const messageId = msg.message_id;

        onMessage({
          text: content.text || "",
          senderId,
          messageId,
          chatId: msg.chat_id,
          chatType: msg.chat_type,
        });
      } catch (err) {
        console.error("[feishu] message parse error:", err.message);
      }
    },
  });

  // WSClient constructor: {appId, appSecret, domain, loggerLevel}
  // eventDispatcher is passed to wsClient.start()
  wsClient = new Lark.WSClient({
    appId: storedAppId,
    appSecret: storedAppSecret,
    domain: Lark.Domain.Feishu,
    loggerLevel: Lark.LoggerLevel.info,
  });

  wsClient.start({ eventDispatcher });
  console.log("[feishu] WebSocket client started, listening for messages");
}

export function stopReceiving() {
  wsClient = null;
}
