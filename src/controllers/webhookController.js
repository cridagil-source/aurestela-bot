import { config } from '../config.js';
import { markAsRead, downloadMedia, sendTextMessage } from '../services/whatsappService.js';
import { handleIncomingSalesMessage } from '../services/salesBotService.js';

// IDs de mensajes ya procesados (Meta a veces reenvía el mismo webhook)
const processedMessageIds = new Map();
const DEDUP_TTL_MS = 6 * 60 * 60 * 1000; // 6 horas

// Cola por cliente: procesa sus mensajes en orden, uno a la vez
const userQueues = new Map();

function isDuplicate(messageId) {
  if (!messageId) return false;
  const now = Date.now();
  // Limpieza periódica de IDs viejos
  if (processedMessageIds.size > 5000) {
    for (const [id, ts] of processedMessageIds) {
      if (now - ts > DEDUP_TTL_MS) processedMessageIds.delete(id);
    }
  }
  if (processedMessageIds.has(messageId)) return true;
  processedMessageIds.set(messageId, now);
  return false;
}

function enqueueForUser(from, task) {
  const previous = userQueues.get(from) || Promise.resolve();
  const next = previous.then(task).catch((err) => {
    console.error(`Error procesando mensaje de ${from}:`, err?.message || err);
  });
  userQueues.set(from, next);
  next.finally(() => {
    if (userQueues.get(from) === next) userQueues.delete(from);
  });
  return next;
}

/**
 * Verificación del Webhook requerida por Meta for Developers (GET)
 */
export function verifyWebhook(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  console.log(`[Webhook Verify] Recibida solicitud GET: mode="${mode}"`);

  if (!config.webhookVerifyToken) {
    console.error('❌ WEBHOOK_VERIFY_TOKEN no está configurado; no se puede verificar el webhook.');
    return res.status(500).send('Verify token not configured');
  }

  if (mode && token) {
    if (mode === 'subscribe' && token === config.webhookVerifyToken) {
      console.log('✅ Webhook verificado correctamente con Meta.');
      // Se devuelve como texto plano para no reflejar HTML
      return res.status(200).type('text/plain').send(String(challenge ?? ''));
    } else {
      console.warn('❌ Token de verificación inválido.');
      return res.status(403).send('Token mismatch');
    }
  }

  console.warn('❌ Petición GET a /webhook sin parámetros requeridos de Meta.');
  return res.status(400).send('Missing params');
}

/**
 * Recepción de mensajes y eventos de WhatsApp (POST)
 */
export async function handleWebhookEvent(req, res) {
  // Siempre respondemos 200 OK inmediatamente para que Meta no reintente el envío
  res.sendStatus(200);

  try {
    const body = req.body;
    if (body?.object !== 'whatsapp_business_account') return;

    // Recorremos todas las entradas y mensajes (Meta puede agrupar varios)
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        if (!value?.messages?.length) continue; // estados 'sent', 'delivered', etc.

        for (const message of value.messages) {
          if (isDuplicate(message.id)) {
            console.log(`[Webhook] Mensaje duplicado ignorado: ${message.id}`);
            continue;
          }
          const contact =
            value.contacts?.find((c) =>
              (message.from && c.wa_id === message.from) ||
              (message.from_user_id && c.user_id === message.from_user_id)
            ) || value.contacts?.[0];

          // Identificador del cliente: su número si Meta lo envía; si el cliente usa
          // nombre de usuario y Meta oculta el número, su ID de usuario (BSUID).
          const customerId = message.from || contact?.wa_id || message.from_user_id || contact?.user_id;
          if (!customerId) {
            console.error('[Webhook] ❌ Mensaje sin identificador de cliente. Campos recibidos:',
              JSON.stringify({ message: Object.keys(message), contact: contact ? Object.keys(contact) : null }));
            continue;
          }
          if (!message.from) {
            console.log(`[Webhook] Cliente sin número visible (usa nombre de usuario${contact?.profile?.username ? ` @${contact.profile.username}` : ''}); se responde por su ID ${customerId}`);
          }
          enqueueForUser(customerId, () => processMessage({ ...message, from: customerId }, contact));
        }
      }
    }
  } catch (error) {
    console.error('Error procesando evento del webhook:', error);
  }
}

/**
 * Procesa un mensaje individual según su tipo
 */
async function processMessage(message, contact) {
  const userName = contact?.profile?.name || (contact?.profile?.username ? `@${contact.profile.username}` : '');
  const from = message.from;

  await markAsRead(message.id);

  let text = '';
  let interactiveId = '';
  let interactiveType = '';
  let mediaBuffer = null;
  let mediaMimeType = '';
  let mediaKind = '';

  switch (message.type) {
    case 'text':
      text = message.text?.body || '';
      break;

    case 'audio':
    case 'voice': {
      const audioId = message.audio?.id || message.voice?.id;
      try {
        const downloaded = await downloadMedia(audioId);
        mediaBuffer = downloaded.buffer;
        mediaMimeType = downloaded.mimeType;
        mediaKind = 'audio';
      } catch (err) {
        console.error('Error al descargar audio:', err.message);
        await sendTextMessage(from, 'Disculpa, no pude escuchar tu nota de voz 🙏. ¿Me lo podrías escribir, por favor?');
        return;
      }
      break;
    }

    case 'image': {
      text = message.image?.caption || '';
      try {
        const downloaded = await downloadMedia(message.image?.id);
        mediaBuffer = downloaded.buffer;
        mediaMimeType = downloaded.mimeType;
        mediaKind = 'image';
      } catch (err) {
        console.error('Error al descargar imagen:', err.message);
        await sendTextMessage(from, 'Disculpa, no pude ver tu imagen 🙏. ¿Me cuentas por escrito qué perfume buscas?');
        return;
      }
      break;
    }

    case 'interactive':
      interactiveType = message.interactive?.type;
      if (interactiveType === 'button_reply') {
        interactiveId = message.interactive.button_reply?.id;
        text = message.interactive.button_reply?.title;
      } else if (interactiveType === 'list_reply') {
        interactiveId = message.interactive.list_reply?.id;
        text = message.interactive.list_reply?.title;
      }
      break;

    case 'button':
      // Formato alternativo de botones de plantilla
      interactiveId = message.button?.payload || message.button?.text;
      text = message.button?.text;
      break;

    case 'reaction':
      // Las reacciones (👍, ❤️...) no requieren respuesta
      return;

    case 'sticker':
      await sendTextMessage(from, '¡Qué buen sticker! 😄 ¿En qué te puedo ayudar? ¿Buscas un perfume para el día a día o para una ocasión especial?');
      return;

    case 'location':
      await sendTextMessage(from, '¡Gracias por tu ubicación! 📍 Un asesor de Auréstela confirma la cobertura y el costo de envío para tu zona. ¿Ya sabes qué fragancia te gustaría?');
      return;

    default:
      // video, document, contacts, unsupported, etc.
      await sendTextMessage(from, 'Por ahora solo puedo leer mensajes de texto, notas de voz e imágenes 🙏. ¿Me cuentas por escrito en qué te puedo ayudar?');
      return;
  }

  await handleIncomingSalesMessage({
    from,
    text,
    interactiveType,
    interactiveId,
    userName,
    mediaBuffer,
    mediaMimeType,
    mediaKind
  });
}
