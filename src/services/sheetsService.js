import axios from 'axios';
import { config } from '../config.js';

// Etiquetas de la ficha de pedido (iguales a las del prompt y del flujo de respaldo)
const FIELD_LABELS = {
  fechaCompra: 'Fecha de compra',
  nombre: 'Nombre Completo',
  telefono: 'Teléfono',
  correo: 'Correo',
  producto: 'Producto que desea comprar el cliente',
  direccion: 'Dirección Completa con nomenclatura',
  metodoPago: 'Método de Pago'
};

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extrae los campos de la ficha de pedido desde el texto (de la IA o del flujo de respaldo).
 * Acepta formatos como "**Nombre Completo:** Juan", "*Nombre Completo:* Juan" o "Nombre Completo: Juan".
 */
export function parseOrderSummary(summary) {
  const result = {};
  const lines = String(summary || '').split(/\r?\n/);

  for (const [field, label] of Object.entries(FIELD_LABELS)) {
    const regex = new RegExp(`^[\\s•\\-]*\\**\\s*${escapeRegex(label)}\\s*:?\\s*\\**\\s*:?\\s*(.*)$`, 'i');
    for (const line of lines) {
      const match = line.match(regex);
      if (match) {
        result[field] = match[1].replace(/\*+/g, '').trim();
        break;
      }
    }
    if (result[field] === undefined) result[field] = '';
  }
  return result;
}

/**
 * Registra o actualiza un prospecto (lead) en la pestaña "Prospectos" de Google Sheets.
 * Se ejecuta en segundo plano; si falla, solo se registra en consola.
 */
export async function upsertLeadInSheet({ phone, name, interest, message }) {
  if (!config.sheetsWebhookUrl || !config.sheetsSecret) return { ok: false, error: 'NOT_CONFIGURED' };

  try {
    const response = await axios.post(
      config.sheetsWebhookUrl,
      {
        secret: config.sheetsSecret,
        tipo: 'lead',
        whatsapp: phone,
        nombre: name || '',
        interes: interest || '',
        ultimoMensaje: String(message || '').slice(0, 500)
      },
      { headers: { 'Content-Type': 'application/json' }, timeout: 20000, maxRedirects: 5 }
    );
    const data = response.data;
    if (data && data.ok) return { ok: true, row: data.row };

    const error = data?.error || (typeof data === 'string' ? data.slice(0, 200) : 'Respuesta inesperada');
    console.error('[Sheets] ❌ No se pudo registrar el prospecto:', error);
    global.lastSheetsError = { error: `Prospecto: ${error}`, timestamp: new Date().toISOString() };
    return { ok: false, error };
  } catch (err) {
    console.error('[Sheets] ❌ Error registrando prospecto:', err.message);
    global.lastSheetsError = { error: `Prospecto: ${err.message}`, timestamp: new Date().toISOString() };
    return { ok: false, error: err.message };
  }
}

/**
 * Envía un pedido a Google Sheets a través de la aplicación web de Apps Script.
 * No lanza errores: si falla, lo registra en consola (el pedido sigue guardado en pedidos.json).
 */
export async function appendOrderToSheet({ phone, summary, origen }) {
  if (!config.sheetsWebhookUrl || !config.sheetsSecret) {
    console.warn('[Sheets] ⚠️ SHEETS_WEBHOOK_URL o SHEETS_SECRET no configurados; el pedido no se envió a Google Sheets.');
    return { ok: false, error: 'NOT_CONFIGURED' };
  }

  const fields = parseOrderSummary(summary);

  try {
    // Apps Script responde con una redirección 302; axios la sigue y devuelve el JSON final
    const response = await axios.post(
      config.sheetsWebhookUrl,
      {
        secret: config.sheetsSecret,
        ...fields,
        whatsapp: phone,
        origen: origen || 'IA',
        estado: 'Pendiente de validar',
        resumen: String(summary || '').replace(/\*+/g, '')
      },
      { headers: { 'Content-Type': 'application/json' }, timeout: 20000, maxRedirects: 5 }
    );

    const data = response.data;
    if (data && data.ok) {
      console.log(`[Sheets] ✅ Pedido registrado en Google Sheets (fila ${data.row}).`);
      return { ok: true, row: data.row };
    }
    const error = data?.error || (typeof data === 'string' ? data.slice(0, 200) : 'Respuesta inesperada');
    console.error('[Sheets] ❌ Google Sheets rechazó el pedido:', error);
    global.lastSheetsError = { error, timestamp: new Date().toISOString() };
    return { ok: false, error };
  } catch (err) {
    console.error('[Sheets] ❌ Error enviando pedido a Google Sheets:', err.message);
    global.lastSheetsError = { error: err.message, timestamp: new Date().toISOString() };
    return { ok: false, error: err.message };
  }
}
