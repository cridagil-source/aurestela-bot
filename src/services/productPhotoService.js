import fs from 'fs';
import path from 'path';

/**
 * Fotos de productos.
 * Las imágenes van en public/img/ con el nombre indicado en "photoFile" (sin extensión).
 * Se aceptan .jpg, .jpeg o .png. Si un perfume no tiene foto, el bot responde sin ella.
 */
export const PRODUCT_PHOTOS = {
  khamrah: { productId: 'prod_khamrah', photoFile: 'khamrah' },
  qaed: { productId: 'prod_qaed', photoFile: 'qaed-al-fursan' },
  armaf: { productId: 'prod_armaf', photoFile: 'armaf-eter' }
};

const EXTENSIONS = ['.jpg', '.jpeg', '.png'];

function getPublicBaseUrl() {
  return (process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || 'https://aurestela-bot.onrender.com')
    .trim()
    .replace(/\/+$/, '');
}

/**
 * Devuelve la URL pública de la foto de un producto, o '' si no existe el archivo.
 * @param {string} productId - id del catálogo (prod_khamrah, prod_qaed, prod_armaf)
 */
export function getProductPhotoUrl(productId) {
  const entry = Object.values(PRODUCT_PHOTOS).find((p) => p.productId === productId);
  if (!entry) return '';
  for (const ext of EXTENSIONS) {
    const fileName = `${entry.photoFile}${ext}`;
    if (fs.existsSync(path.resolve('public', 'img', fileName))) {
      return `${getPublicBaseUrl()}/img/${fileName}`;
    }
  }
  return '';
}

/**
 * Extrae la etiqueta [FOTO:clave] que agrega la IA y la quita del texto.
 * @returns {{ text: string, productId: string }}
 */
export function extractPhotoTag(reply) {
  let productId = '';
  const text = String(reply || '')
    .replace(/\[\s*FOTO\s*:\s*([a-z_\- ]+)\s*\]/gi, (_, key) => {
      const entry = PRODUCT_PHOTOS[key.trim().toLowerCase()];
      if (entry && !productId) productId = entry.productId;
      return '';
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, productId };
}
