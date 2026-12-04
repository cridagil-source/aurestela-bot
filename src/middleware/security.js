import crypto from 'crypto';
import { config } from '../config.js';

/**
 * Compara dos cadenas en tiempo constante (evita ataques de temporización).
 */
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Protege rutas administrativas (/leads, /pedidos, /diag, /test-ai) con
 * autenticación HTTP Basic. El navegador mostrará un cuadro de usuario/contraseña.
 * Usuario: cualquiera (por ejemplo "admin"). Contraseña: ADMIN_PASSWORD.
 * Si ADMIN_PASSWORD no está configurada, las rutas quedan bloqueadas.
 */
export function requireAdmin(req, res, next) {
  if (!config.adminPassword) {
    console.warn(`[Seguridad] Acceso bloqueado a ${req.path}: ADMIN_PASSWORD no está configurada.`);
    return res.status(503).send('Panel deshabilitado: configura la variable ADMIN_PASSWORD en el servidor.');
  }

  const header = req.headers.authorization || '';
  if (header.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf-8');
    const password = decoded.slice(decoded.indexOf(':') + 1);
    if (safeEqual(password, config.adminPassword)) {
      return next();
    }
  }

  res.set('WWW-Authenticate', 'Basic realm="Panel Aurestela", charset="UTF-8"');
  return res.status(401).send('Autenticación requerida');
}

/**
 * Guarda el cuerpo crudo de la petición (necesario para validar la firma de Meta).
 * Se usa como opción "verify" de express.json().
 */
export function captureRawBody(req, res, buf) {
  req.rawBody = buf;
}

/**
 * Valida la cabecera X-Hub-Signature-256 que Meta envía en cada POST del webhook.
 * Firma = HMAC-SHA256(cuerpo crudo, App Secret).
 */
export function verifyMetaSignature(req, res, next) {
  if (!config.metaAppSecret) {
    console.warn('[Seguridad] ⚠️ META_APP_SECRET no configurado: el webhook acepta peticiones SIN validar la firma de Meta.');
    return next();
  }

  const signature = req.headers['x-hub-signature-256'] || '';
  if (!signature.startsWith('sha256=') || !req.rawBody) {
    console.warn('[Seguridad] ❌ Webhook rechazado: falta la firma X-Hub-Signature-256.');
    return res.sendStatus(401);
  }

  const expected = 'sha256=' + crypto
    .createHmac('sha256', config.metaAppSecret)
    .update(req.rawBody)
    .digest('hex');

  if (!safeEqual(signature, expected)) {
    console.warn('[Seguridad] ❌ Webhook rechazado: firma inválida.');
    return res.sendStatus(401);
  }

  return next();
}

/**
 * Escapa texto para insertarlo de forma segura en HTML (evita XSS).
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
