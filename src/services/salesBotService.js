import { sendTextMessage, sendButtonMessage, sendListMessage, sendImageMessage } from './whatsappService.js';
import { getProductPhotoUrl, extractPhotoTag } from './productPhotoService.js';
import { saveLead } from './leadService.js';
import { getSalesAiResponse, isAiConfigured } from './aiService.js';
import { getSession, getColombiaDate, saveOrder, addMessageToHistory } from './sessionService.js';
import { config } from '../config.js';

// Catálogo oficial de Auréstela Perfumería
export const CATALOG = [
  {
    id: 'prod_qaed',
    title: 'Qaed Al Fursan - Lattafa',
    fullName: 'Qaed Al Fursan de Lattafa — 100 ml',
    price: '$150.000 COP',
    description: 'Frutal, especiado y amaderado.',
    details: '🍍 *Qaed Al Fursan de Lattafa — 100 ml*\n' +
      '• *Precio:* $150.000 COP\n' +
      '• *Perfil:* Frutal, especiado y amaderado.\n' +
      '• *Salida:* Piña y azafrán.\n' +
      '• *Corazón:* Abeto balsámico y jazmín.\n' +
      '• *Fondo:* Cedro, ámbar y madera de oud.\n\n' +
      '✨ Ideal para tardes o noches frescas, climas templados o fríos.'
  },
  {
    id: 'prod_armaf',
    title: 'Armaf Eter Arabian Sky',
    fullName: 'Armaf Eter Arabian Sky — 100 ml EDP',
    price: '$358.000 COP',
    description: 'Fragancia unisex. Cítrico, frutal y cuero.',
    details: '🌌 *Armaf Eter Arabian Sky — 100 ml EDP (Unisex)*\n' +
      '• *Precio:* $358.000 COP\n' +
      '• *Perfil:* Aromático, cítrico, frutal y amaderado, con matices dulces y de cuero.\n' +
      '• *Salida:* Pimienta, pomelo, naranja, piña, bergamota y limón.\n' +
      '• *Corazón:* Lavanda, geranio, ylang-ylang y caramelo.\n' +
      '• *Fondo:* Pachulí, vetiver, cedro, almizcle, cuero y ámbar.\n\n' +
      '✨ Muy versátil para clima cálido/templado, oficina y salidas.'
  },
  {
    id: 'prod_khamrah',
    title: 'Khamrah - Lattafa',
    fullName: 'Khamrah de Lattafa — 100 ml',
    price: '$155.000 COP',
    description: 'Unisex y original. Dulce, cálido gourmand.',
    details: '🍯 *Khamrah de Lattafa — 100 ml (Unisex y Original)*\n' +
      '• *Precio:* $155.000 COP\n' +
      '• *Perfil:* Dulce, cálido, especiado y envolvente (dátiles, vainilla, praliné).\n' +
      '• *Salida:* Canela, nuez moscada y bergamota.\n' +
      '• *Corazón:* Dátiles, praliné, nardos y Mahonial.\n' +
      '• *Fondo:* Vainilla, haba tonka, mirra, benjuí, ámbar y Akigalawood.\n\n' +
      '✨ Perfecto para noches frescas, frío, citas y eventos especiales.'
  }
];

// Pasos del flujo de captura de pedidos
const ORDER_STEPS = [
  { field: 'nombre', prompt: '¡Claro que sí! Para tomar tu pedido, ¿me compartes tu nombre completo, por favor?' },
  { field: 'telefono', prompt: 'Con mucho gusto. ¿A qué número de teléfono te podemos contactar?' },
  { field: 'correo', prompt: 'Gracias. ¿Cuál es tu correo electrónico?' },
  { field: 'producto', prompt: '¿Cuál es el producto del catálogo que deseas comprar?' },
  { field: 'direccion', prompt: 'Por favor compárteme tu dirección completa con nomenclatura para la entrega:' },
  { field: 'metodoPago', prompt: '¿Qué método de pago prefieres? (Opciones: Transferencia bancaria, Efectivo, Nequi o Daviplata)' }
];

/**
 * Procesa cada mensaje recibido y responde según las directrices de Auréstela Perfumería
 */
// Nombres legibles de los botones (para el historial de la IA y la hoja de prospectos)
const BUTTON_LABELS = {
  btn_catalog: 'Ver fragancias',
  btn_buy: 'Hacer un pedido',
  btn_advisor: 'Hablar con un asesor'
};

/**
 * Envía la respuesta de la IA. Si trae la etiqueta [FOTO:...] y ese perfume aún no se le
 * mostró al cliente en esta conversación, envía la foto con el texto al pie.
 */
async function sendAiReply(to, reply) {
  const { text, productId } = extractPhotoTag(reply);
  const session = getSession(to);
  session.sentPhotos = session.sentPhotos || new Set();

  const photoUrl = productId && !session.sentPhotos.has(productId) ? getProductPhotoUrl(productId) : '';
  if (photoUrl) {
    try {
      if (text.length <= 1024) {
        await sendImageMessage(to, photoUrl, text);
      } else {
        await sendImageMessage(to, photoUrl);
        await sendTextMessage(to, text);
      }
      session.sentPhotos.add(productId);
      return;
    } catch (err) {
      console.warn(`[Fotos] No se pudo enviar la foto de ${productId}; se envía solo el texto.`);
    }
  }
  if (text) await sendTextMessage(to, text);
}

/**
 * Envía la ficha de un producto con su foto (si existe) y botones de acción.
 */
async function sendProductCard(to, product) {
  const session = getSession(to);
  session.lastSelectedProduct = product;
  session.sentPhotos = session.sentPhotos || new Set();

  const buttons = [
    { id: 'btn_buy', title: 'Quiero pedirlo 🛒' },
    { id: 'btn_catalog', title: 'Ver otras fragancias' },
    { id: 'btn_advisor', title: 'Hablar con Asesor' }
  ];
  const body = `${product.details}\n\n¿Te gustaría que te ayude a pedirlo?`;
  const photoUrl = getProductPhotoUrl(product.id);

  try {
    await sendButtonMessage(to, body, buttons, photoUrl);
    if (photoUrl) session.sentPhotos.add(product.id);
  } catch (err) {
    if (!photoUrl) throw err;
    console.warn(`[Fotos] Falló el envío con foto de ${product.id}; se reintenta sin foto.`);
    await sendButtonMessage(to, body, buttons);
  }
  addMessageToHistory(to, 'model', `Te muestro los detalles de ${product.fullName} (${product.price}). ¿Te gustaría que te ayude a pedirlo?`);
}

// Palabras que identifican cada perfume en el flujo de respaldo (sin IA)
const PRODUCT_KEYWORDS = {
  prod_khamrah: ['khamrah', 'kamrah', 'khamra'],
  prod_qaed: ['qaed', 'fursan', 'qaed al fursan'],
  prod_armaf: ['armaf', 'eter', 'arabian sky']
};

function findMentionedProduct(lowerText) {
  const matches = CATALOG.filter((p) => (PRODUCT_KEYWORDS[p.id] || []).some((k) => lowerText.includes(k)));
  return matches.length === 1 ? matches[0] : null;
}

function describeSelection(selectedId, fallbackTitle) {
  const product = CATALOG.find((p) => p.id === selectedId);
  if (product) return product.fullName;
  return BUTTON_LABELS[selectedId] || fallbackTitle || selectedId;
}

export async function handleIncomingSalesMessage({
  from,
  text,
  interactiveType,
  interactiveId,
  userName,
  mediaBuffer,
  mediaMimeType,
  mediaKind
}) {
  const cleanText = (text || '').trim();
  const session = getSession(from);
  const mediaLabel = mediaKind === 'image' ? 'Imagen' : mediaKind === 'audio' ? 'Nota de voz' : '';
  const selectionLabel = interactiveId ? describeSelection(interactiveId, cleanText) : '';

  console.log(`[Auréstela] Mensaje de ${from} (${userName || 'Cliente'}): "${selectionLabel || cleanText || mediaLabel}"`);

  // Guardar en CRM de prospectos (archivo local + Google Sheets)
  const product = CATALOG.find((p) => p.id === interactiveId);
  saveLead({
    phone: from,
    name: userName,
    interest: product ? product.fullName : '',
    message: selectionLabel ? `[Botón] ${selectionLabel}` : (cleanText || mediaLabel)
  });

  // 1. Manejo de clics en botones interactivos
  if (interactiveId) {
    await handleInteractiveSelection(from, interactiveId, userName, selectionLabel);
    return;
  }

  // 2. Si la IA de Gemini está habilitada, la usamos prioritariamente con el prompt oficial
  const aiResponse = await getSalesAiResponse({
    from,
    text: cleanText,
    mediaBuffer,
    mediaMimeType,
    mediaKind,
    userName
  });

  if (aiResponse) {
    console.log(`[SalesBot] ✅ Respuesta generada por Gemini para ${from}`);
    await sendAiReply(from, aiResponse);
    return;
  }

  if (mediaKind && !cleanText) {
    // Sin IA no podemos entender audios ni imágenes
    await sendTextMessage(from, mediaKind === 'image'
      ? 'Gracias por la imagen 🙏. En este momento no puedo verla; ¿me cuentas por escrito qué perfume buscas?'
      : 'Gracias por tu nota de voz 🙏. En este momento no puedo escucharla; ¿me lo podrías escribir?');
    return;
  }

  console.log(`[SalesBot] ℹ️ Usando flujo de respaldo para ${from}`);
  // 3. Fallback inteligente si no hay API Key de IA configurada
  await handleRuleBasedFlow(from, cleanText, userName, session);
}

/**
 * Manejo de botones y catálogo interactivo.
 * Cada selección se registra en el historial para que la IA sepa qué eligió el cliente.
 */
async function handleInteractiveSelection(to, selectedId, userName, selectionLabel) {
  const session = getSession(to);
  addMessageToHistory(to, 'user', `[El cliente seleccionó: ${selectionLabel}]`);

  if (selectedId === 'btn_catalog') {
    session.lastSelectedProduct = null;
    await sendFragranceCatalog(to);
    addMessageToHistory(to, 'model', '[Se mostró el catálogo de fragancias con sus precios]');
    return;
  }

  if (selectedId === 'btn_advisor') {
    await sendHumanAdvisorContact(to);
    addMessageToHistory(to, 'model', '[Se informó que un asesor revisará la conversación]');
    return;
  }

  if (selectedId === 'btn_buy') {
    const product = session.lastSelectedProduct;
    // Con IA disponible, la IA conduce la captura del pedido (ya sabe qué perfume eligió)
    if (isAiConfigured()) {
      const aiResponse = await getSalesAiResponse({
        from: to,
        text: product ? `Quiero hacer el pedido de ${product.fullName}.` : 'Quiero hacer un pedido.',
        userName
      });
      if (aiResponse) {
        await sendAiReply(to, aiResponse);
        return;
      }
    }
    // Respaldo sin IA: captura paso a paso
    session.isCapturingOrder = true;
    session.orderStep = 0;
    session.orderData = product ? { producto: product.fullName } : {};
    await sendTextMessage(to, ORDER_STEPS[0].prompt);
    return;
  }

  // Si seleccionó una fragancia del catálogo
  const product = CATALOG.find((p) => p.id === selectedId);
  if (product) {
    await sendProductCard(to, product);
    return;
  }

  await sendWelcomeGreeting(to);
}

/**
 * Saludo oficial de Auréstela Perfumería
 */
async function sendWelcomeGreeting(to) {
  const greeting = '¡Hola! Te damos la bienvenida a *Auréstela Perfumería*. Con mucho gusto te ayudo a elegir. ¿Buscas algo para el día a día o para una ocasión especial?';
  const buttons = [
    { id: 'btn_catalog', title: 'Ver Fragancias 🌸' },
    { id: 'btn_buy', title: 'Hacer un Pedido 🛒' },
    { id: 'btn_advisor', title: 'Hablar con Asesor 👤' }
  ];
  await sendButtonMessage(to, greeting, buttons);
}

/**
 * Enviar catálogo desplegable de perfumes
 */
async function sendFragranceCatalog(to) {
  const sections = [
    {
      title: 'Perfumes Disponibles',
      rows: CATALOG.map((item) => ({
        id: item.id,
        title: item.title,
        description: `${item.price} - ${item.description}`
      }))
    }
  ];

  await sendListMessage(
    to,
    'Te presento nuestras fragancias disponibles en Auréstela Perfumería. Toca el botón para ver detalles y notas olfativas:',
    'Ver Fragancias',
    sections
  );
}

/**
 * Enlace con asesor humano
 */
async function sendHumanAdvisorContact(to) {
  const message = 'Claro que sí, con mucho gusto. Un asesor de *Auréstela Perfumería* revisará esta conversación para brindarte atención personalizada en breve.';
  await sendTextMessage(to, message);
}

/**
 * Flujo estructurado de ventas y captura de pedido (Fallback sin IA)
 */
async function handleRuleBasedFlow(from, text, userName, session) {
  const lower = text.toLowerCase();

  // Si está en proceso de captura de pedido
  if (session.isCapturingOrder) {
    const stepIndex = session.orderStep || 0;
    const currentStep = ORDER_STEPS[stepIndex];

    if (currentStep) {
      session.orderData[currentStep.field] = text;
      // Saltar los datos que ya tenemos (p. ej. el producto elegido en el catálogo)
      let nextStepIndex = stepIndex + 1;
      while (nextStepIndex < ORDER_STEPS.length && session.orderData[ORDER_STEPS[nextStepIndex].field]) {
        nextStepIndex++;
      }

      if (nextStepIndex < ORDER_STEPS.length) {
        session.orderStep = nextStepIndex;
        await sendTextMessage(from, ORDER_STEPS[nextStepIndex].prompt);
        return;
      } else {
        // Pedido completado
        session.isCapturingOrder = false;
        const fecha = getColombiaDate();
        const d = session.orderData;

        const ficha =
          `**Fecha de compra:** ${fecha}\n` +
          `**Nombre Completo:** ${d.nombre || ''}\n` +
          `**Teléfono:** ${d.telefono || from}\n` +
          `**Correo:** ${d.correo || ''}\n` +
          `**Producto que desea comprar el cliente:** ${d.producto || ''}\n` +
          `**Dirección Completa con nomenclatura:** ${d.direccion || ''}\n` +
          `**Método de Pago:** ${d.metodoPago || ''}`;

        saveOrder(from, ficha, 'Flujo de respaldo');

        // WhatsApp usa *texto* para negrita (no **texto**)
        const respuestaFinal =
          `¡Listo! He organizado la información de tu solicitud:\n\n${ficha.replace(/\*\*/g, '*')}\n\n` +
          `Un asesor de Auréstela Perfumería recibirá y validará tus datos para confirmar el pedido. ¡Muchas gracias por tu compra! ✨`;

        await sendTextMessage(from, respuestaFinal);
        return;
      }
    }
  }

  // Detección de intención de compra
  if (
    lower.includes('lo quiero') ||
    lower.includes('quiero comprar') ||
    lower.includes('quiero hacer el pedido') ||
    lower.includes('hacer pedido') ||
    lower.includes('como lo pago') ||
    lower.includes('cómo lo pago') ||
    lower.includes('pedir')
  ) {
    session.isCapturingOrder = true;
    session.orderStep = 0;
    session.orderData = {};
    await sendTextMessage(from, ORDER_STEPS[0].prompt);
    return;
  }

  // Pregunta por un perfume específico: ficha con foto y botones
  const mentioned = findMentionedProduct(lower);
  if (mentioned) {
    await sendProductCard(from, mentioned);
    return;
  }

  // Saludos iniciales
  if (
    lower === 'hola' ||
    lower === 'buenas' ||
    lower === 'inicio' ||
    lower === 'menu' ||
    lower.includes('buenos dias') ||
    lower.includes('buenas tardes') ||
    lower.includes('buenas noches')
  ) {
    await sendWelcomeGreeting(from);
    return;
  }

  // Preguntas de recomendación por ocasión o clima
  if (
    lower.includes('calido') ||
    lower.includes('cálido') ||
    lower.includes('dia') ||
    lower.includes('día') ||
    lower.includes('oficina') ||
    lower.includes('fresco') ||
    lower.includes('versatil') ||
    lower.includes('versátil') ||
    lower.includes('diario')
  ) {
    const msg = '¡Excelente elección! Para un uso versátil y diario, la opción ideal es *Armaf Eter Arabian Sky ($358.000 COP)*. Es una fragancia unisex que abre con notas cítricas y frutales muy frescas, con un fondo amaderado y toques de caramelo y cuero que le dan muchísima elegancia.\n\n¿Te gustaría que te ayude a coordinar tu pedido?';
    await sendTextMessage(from, msg);
    return;
  }

  if (lower.includes('noche') || lower.includes('frio') || lower.includes('frío') || lower.includes('dulce') || lower.includes('cita') || lower.includes('fiesta')) {
    const msg = 'Si te gustan los aromas dulces y envolventes para la noche, Khamrah puede ser una buena opción ($155.000 COP). Si prefieres algo frutal, especiado y amaderado para una noche fresca, miraría Qaed Al Fursan ($150.000 COP). ¿Cuál de esos perfiles se acerca más a lo que buscas?';
    await sendTextMessage(from, msg);
    return;
  }

  if (lower.includes('catalogo') || lower.includes('catálogo') || lower.includes('perfumes') || lower.includes('fragancias') || lower.includes('precios')) {
    await sendFragranceCatalog(from);
    return;
  }

  if (lower.includes('asesor') || lower.includes('humano') || lower.includes('persona')) {
    await sendHumanAdvisorContact(from);
    return;
  }

  // Preguntas sobre originalidad y garantía
  if (lower.includes('original') || lower.includes('copia') || lower.includes('replica') || lower.includes('réplica') || lower.includes('calidad') || lower.includes('garantia') || lower.includes('garantía')) {
    const msg = 'Con mucho gusto te cuento. En *Auréstela Perfumería* distribuimos perfumes de casas como Lattafa y Armaf. Nuestro *Khamrah de Lattafa ($155.000 COP)* es original. Para cualquier detalle sobre garantías o cambios, un asesor de Auréstela te puede orientar. ¿Te gustaría conocer alguna fragancia en específico?';
    await sendTextMessage(from, msg);
    return;
  }

  // Preguntas sobre precios
  if (lower.includes('precio') || lower.includes('precios') || lower.includes('cuanto vale') || lower.includes('cuánto vale') || lower.includes('cuanto cuesta') || lower.includes('cuánto cuesta') || lower.includes('costo') || lower.includes('valor')) {
    const msg = 'Con mucho gusto, te comparto los precios de nuestras fragancias disponibles:\n\n' +
      '🌸 *Qaed Al Fursan de Lattafa (100 ml):* $150.000 COP\n' +
      '🌸 *Khamrah de Lattafa (100 ml):* $155.000 COP (Original)\n' +
      '🌸 *Armaf Eter Arabian Sky (100 ml EDP):* $358.000 COP\n\n' +
      '¿Cuál de ellas te gustaría ordenar o conocer más a fondo?';
    await sendTextMessage(from, msg);
    return;
  }

  // Preguntas sobre métodos de pago
  if (lower.includes('pago') || lower.includes('pagar') || lower.includes('metodo') || lower.includes('método') || lower.includes('nequi') || lower.includes('daviplata') || lower.includes('transferencia') || lower.includes('efectivo')) {
    const msg = 'Manejamos estos métodos de pago: *Transferencia bancaria, Efectivo, Nequi y Daviplata*. Una vez que nos indiques qué fragancia deseas, un asesor valida tus datos para coordinar el despacho. ¿Te gustaría realizar tu pedido?';
    await sendTextMessage(from, msg);
    return;
  }

  // Respuesta por defecto con el tono cálido de Auréstela
  const defaultMsg = 'Con mucho gusto te oriento. En *Auréstela Perfumería* distribuimos perfumes de casas como Lattafa y Armaf. ' +
    'Puedes ver nuestras fragancias, hacer un pedido o hablar con un asesor para resolver cualquier inquietud. ' +
    '¿Buscas algo fresco para el día o algo dulce e intenso para la noche?';
  await sendButtonMessage(from, defaultMsg, [
    { id: 'btn_catalog', title: 'Ver Fragancias 🌸' },
    { id: 'btn_buy', title: 'Hacer un Pedido 🛒' },
    { id: 'btn_advisor', title: 'Hablar con Asesor 👤' }
  ]);
}
