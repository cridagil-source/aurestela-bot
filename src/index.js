import express from 'express';
import fs from 'fs';
import path from 'path';
import { config } from './config.js';
import { verifyWebhook, handleWebhookEvent } from './controllers/webhookController.js';
import { getLeads } from './services/leadService.js';
import { requireAdmin, captureRawBody, verifyMetaSignature, escapeHtml } from './middleware/security.js';

const app = express();

// Middleware para procesar cuerpos JSON (guarda el cuerpo crudo para validar la firma de Meta)
app.use(express.json({ verify: captureRawBody }));

// Servir la página web del negocio (Landing Page y Políticas)
app.use(express.static('public'));

// Registro de peticiones entrantes para diagnóstico
app.use((req, res, next) => {
  console.log(`[HTTP] ${new Date().toLocaleTimeString()} -> ${req.method} ${req.url}`);
  next();
});

// Endpoint de salud / prueba en navegador
app.get('/', (req, res) => {
  res.send(`
    <html>
      <head><title>WhatsApp Sales Bot</title></head>
      <body style="font-family: Arial, sans-serif; text-align: center; padding-top: 50px;">
        <h1>🚀 WhatsApp Sales Bot Activo</h1>
        <p>Servidor Node.js / Express funcionando correctamente.</p>
        <p>App ID: <code>${config.metaAppId}</code></p>
        <p>Endpoint del Webhook: <code>/webhook</code></p>
        <p><a href="/leads">📊 Ver Leads Registrados</a></p>
      </body>
    </html>
  `);
});

// Endpoint para consultar prospectos (leads) con panel visual HTML o JSON
app.get('/leads', requireAdmin, (req, res) => {
  const leads = getLeads();

  // Si pide JSON explícitamente o es petición de API
  if (req.query.format === 'json' || req.headers.accept?.includes('application/json')) {
    return res.json({
      total: leads.length,
      leads
    });
  }

  // Dashboard visual HTML
  const rows = leads.map((l) => {
    // Clientes con nombre de usuario llegan con un ID (p. ej. "CO.123...") en vez de número: sin enlace wa.me
    const isPhone = /^\+?\d{8,15}$/.test(String(l.phone || ''));
    const cleanPhone = isPhone ? String(l.phone).replace(/\D/g, '') : '';
    const dateFormatted = l.lastInteraction ? new Date(l.lastInteraction).toLocaleString('es-ES') : '-';
    return `
      <tr>
        <td><strong>${escapeHtml(l.name || 'Sin nombre')}</strong></td>
        <td><code>${escapeHtml(l.phone)}</code></td>
        <td><span class="badge">${escapeHtml(l.interest || 'General')}</span></td>
        <td style="max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(l.lastMessage || '-')}</td>
        <td>${escapeHtml(dateFormatted)}</td>
        <td>
          ${cleanPhone
            ? `<a class="wa-btn" href="https://wa.me/${cleanPhone}" target="_blank">💬 Abrir WhatsApp</a>`
            : '<span style="font-size:12px;color:#65676b;">Número oculto (usuario de WhatsApp)</span>'}
        </td>
      </tr>
    `;
  }).join('');

  res.send(`
    <!DOCTYPE html>
    <html lang="es">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Panel de Leads - ${config.businessName}</title>
        <style>
          * { box-sizing: border-box; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f0f2f5; margin: 0; padding: 24px; color: #1c1e21; }
          .container { max-width: 1000px; margin: 0 auto; background: white; border-radius: 12px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); padding: 24px; }
          .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e4e6eb; padding-bottom: 16px; margin-bottom: 20px; }
          h1 { margin: 0; font-size: 24px; color: #075e54; }
          .count-badge { background: #25d366; color: white; padding: 6px 14px; border-radius: 20px; font-weight: bold; font-size: 14px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          th { background: #f7f8fa; text-align: left; padding: 12px; font-size: 13px; text-transform: uppercase; color: #65676b; border-bottom: 2px solid #ddd; }
          td { padding: 12px; border-bottom: 1px solid #e4e6eb; font-size: 14px; }
          tr:hover { background: #f9fbfd; }
          .badge { background: #e7f3ff; color: #1877f2; padding: 4px 10px; border-radius: 12px; font-size: 12px; font-weight: 600; display: inline-block; }
          .wa-btn { background: #25d366; color: white; text-decoration: none; padding: 6px 12px; border-radius: 6px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }
          .wa-btn:hover { background: #1ebc59; }
          .empty { text-align: center; padding: 40px; color: #8a8d91; }
          .nav-links { margin-top: 20px; text-align: right; font-size: 13px; }
          .nav-links a { color: #1877f2; text-decoration: none; margin-left: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div>
              <h1>📊 Prospectos Registrados (Leads)</h1>
              <p style="margin: 4px 0 0 0; color: #65676b; font-size: 14px;">Negocio: <strong>${config.businessName}</strong></p>
            </div>
            <span class="count-badge">${leads.length} Prospectos</span>
          </div>

          ${leads.length === 0 ? `
            <div class="empty">
              <h3>Aún no hay prospectos registrados</h3>
              <p>Cuando un cliente escriba a tu WhatsApp o seleccione un producto, aparecerá aquí automáticamente con botón directo para chatear con él.</p>
            </div>
          ` : `
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Teléfono</th>
                  <th>Interés</th>
                  <th>Último Mensaje</th>
                  <th>Fecha</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                ${rows}
              </tbody>
            </table>
          `}

          <div class="nav-links">
            <a href="/leads?format=json" target="_blank">📥 Exportar JSON</a>
            <a href="/">🏠 Estado del Servidor</a>
          </div>
        </div>
      </body>
    </html>
  `);
});

// Endpoint para consultar pedidos capturados
app.get('/pedidos', requireAdmin, (req, res) => {
  try {
    const ordersFile = path.resolve('data/pedidos.json');
    const orders = fs.existsSync(ordersFile) ? JSON.parse(fs.readFileSync(ordersFile, 'utf-8') || '[]') : [];
    res.json({
      total: orders.length,
      pedidos: orders
    });
  } catch (err) {
    res.status(500).json({ error: 'Error al leer pedidos' });
  }
});

// Endpoint para probar la conexión con Google Sheets (escribe una fila de prueba)
app.get('/test-sheets', requireAdmin, async (req, res) => {
  const { appendOrderToSheet } = await import('./services/sheetsService.js');
  const result = await appendOrderToSheet({
    phone: '000000000000',
    origen: 'PRUEBA (borrar esta fila)',
    summary:
      `**Fecha de compra:** ${new Date().toLocaleDateString('es-CO', { timeZone: 'America/Bogota' })}\n` +
      '**Nombre Completo:** Cliente de Prueba\n' +
      '**Teléfono:** 3000000000\n' +
      '**Correo:** prueba@ejemplo.com\n' +
      '**Producto que desea comprar el cliente:** Khamrah de Lattafa — 100 ml\n' +
      '**Dirección Completa con nomenclatura:** Calle 1 # 2-3\n' +
      '**Método de Pago:** Nequi'
  });
  res.status(result.ok ? 200 : 500).json(result);
});

// Endpoint de diagnóstico para verificar el estado de la IA y variables en Render
app.get('/diag', requireAdmin, async (req, res) => {
  const geminiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GEMINI_KEY ||
    process.env.API_KEY ||
    ''
  ).trim();

  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    geminiKeyDetected: !!geminiKey,
    geminiKeyLength: geminiKey.length,
    webhookSignatureCheck: config.metaAppSecret ? 'ACTIVA' : 'DESACTIVADA (falta META_APP_SECRET)',
    googleSheets: config.sheetsWebhookUrl && config.sheetsSecret ? 'CONFIGURADO' : 'NO CONFIGURADO (falta SHEETS_WEBHOOK_URL o SHEETS_SECRET)',
    lastSheetsError: global.lastSheetsError || 'Ningún error registrado',
    lastAiError: global.lastAiError
      ? { error: global.lastAiError.error, message: global.lastAiError.message, timestamp: global.lastAiError.timestamp }
      : 'Ningún error registrado',
    lastAiSuccess: global.lastAiSuccess || 'Ninguna respuesta exitosa aún'
  });
});

// Endpoint para probar directamente la IA desde el navegador
app.get('/test-ai', requireAdmin, async (req, res) => {
  try {
    const { getSalesAiResponse } = await import('./services/aiService.js');
    const result = await getSalesAiResponse({
      from: 'test_web',
      text: 'Hola, recomiéndame un perfume versátil para uso diario',
      userName: 'Cristian'
    });
    res.json({
      success: !!result,
      result: result || 'IA devolvió null',
      lastAiError: global.lastAiError?.message || null
    });
  } catch (err) {
    console.error('[test-ai] Error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Rutas de Webhook para WhatsApp Cloud API
app.get(['/webhook', '/webhook/'], verifyWebhook);
app.post(['/webhook', '/webhook/'], verifyMetaSignature, handleWebhookEvent);

// Iniciar servidor escuchando en todas las interfaces de red (0.0.0.0)
app.listen(config.port, '0.0.0.0', () => {
  console.log(`=================================================`);
  console.log(`🤖 WhatsApp Sales Bot está listo en puerto ${config.port}`);
  console.log(`📡 URL local del webhook: http://localhost:${config.port}/webhook`);
  console.log(`🔑 Verify Token: ${config.webhookVerifyToken ? 'configurado' : '❌ FALTA WEBHOOK_VERIFY_TOKEN'}`);
  console.log(`🛡️  Firma del webhook: ${config.metaAppSecret ? 'validación ACTIVA' : '⚠️ SIN validar (falta META_APP_SECRET)'}`);
  console.log(`🔒 Panel admin: ${config.adminPassword ? 'protegido con contraseña' : '⚠️ bloqueado (falta ADMIN_PASSWORD)'}`);
  console.log(`=================================================`);

  // Auto-ping para mantener el servidor despierto 24/7 en Render (evita el "spin down" del plan gratuito)
  const serviceUrl = process.env.RENDER_EXTERNAL_URL || 'https://aurestela-bot.onrender.com';
  if (process.env.RENDER || process.env.NODE_ENV === 'production') {
    console.log(`[Keep-Alive] Iniciando rutina anti-suspensión cada 10 minutos para ${serviceUrl}`);
    setInterval(async () => {
      try {
        const res = await fetch(serviceUrl);
        console.log(`[Keep-Alive] Ping preventivo enviado con éxito (Status: ${res.status})`);
      } catch (err) {
        console.warn(`[Keep-Alive] Error enviando ping:`, err.message);
      }
    }, 10 * 60 * 1000);
  }
});

