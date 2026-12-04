import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: process.env.PORT || 3000,
  metaAppId: process.env.META_APP_ID || '2378713672945922',
  // App Secret de Meta (Configuración de la app > Básica). Se usa para validar la firma del webhook.
  metaAppSecret: (process.env.META_APP_SECRET || '').trim(),
  // Sin valor por defecto: debe definirse en .env / Render
  webhookVerifyToken: (process.env.WEBHOOK_VERIFY_TOKEN || '').trim(),
  // Contraseña del panel administrativo (/leads, /pedidos, /diag, /test-ai)
  adminPassword: (process.env.ADMIN_PASSWORD || '').trim(),
  // Google Sheets (aplicación web de Apps Script) para registrar pedidos
  sheetsWebhookUrl: (process.env.SHEETS_WEBHOOK_URL || '').trim(),
  sheetsSecret: (process.env.SHEETS_SECRET || '').trim(),
  whatsappToken: process.env.WHATSAPP_TOKEN || '',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '1331242046748065',
  businessName: process.env.BUSINESS_NAME || 'AURÉSTELA PERFUMERÍA',
  salesAdvisorPhone: process.env.SALES_ADVISOR_PHONE || '',
  graphApiVersion: 'v21.0'
};
