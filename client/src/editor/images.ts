// Bilder im Plan (Fotos, Skizzen …): vor dem Hochladen verkleinern, beim Anzeigen zwischenspeichern

/** längste Seite höchstens so viele Pixel – reicht für A3/A0-Druck eines Ausschnitts, hält Plan und PDF klein */
const MAX_PX = 2400;

/**
 * Bilddatei lesen (auch iPad-Fotos), auf MAX_PX verkleinern.
 * Bilder mit Transparenz (z. B. PNG-Logos) bleiben PNG, alles andere wird JPG.
 */
export async function prepareImage(f: File, maxPx = MAX_PX): Promise<{ blob: Blob; type: 'image/jpeg' | 'image/png'; w: number; h: number }> {
  let src: CanvasImageSource & { width: number; height: number };
  let close = () => {};
  try {
    const bmp = await createImageBitmap(f);
    src = bmp; close = () => bmp.close();
  } catch {
    // ältere Browser: über ein <img>
    const url = URL.createObjectURL(f);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      src = Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight });
    } catch { URL.revokeObjectURL(url); throw new Error('Das Bild konnte nicht gelesen werden.'); }
    close = () => URL.revokeObjectURL(url);
  }
  try {
    const w0 = src.width, h0 = src.height;
    if (!w0 || !h0) throw new Error('Das Bild ist leer.');
    const k = Math.min(1, maxPx / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.drawImage(src, 0, 0, w, h);
    // durchsichtige Stellen? (nur bei Dateiarten, die das können)
    let alpha = false;
    if (/png|gif|webp/i.test(f.type) || /\.(png|gif|webp)$/i.test(f.name)) {
      const px = g.getImageData(0, 0, w, h).data;
      for (let i = 3; i < px.length; i += 16) if (px[i] < 250) { alpha = true; break; }
    }
    const type = alpha ? 'image/png' : 'image/jpeg';
    if (!alpha) {
      // JPG kennt keine Transparenz: auf Weiß legen
      const c2 = document.createElement('canvas');
      c2.width = w; c2.height = h;
      const g2 = c2.getContext('2d')!;
      g2.fillStyle = '#ffffff'; g2.fillRect(0, 0, w, h);
      g2.drawImage(c, 0, 0);
      const blob = await new Promise<Blob | null>((r) => c2.toBlob(r, type, 0.85));
      if (!blob) throw new Error('Das Bild konnte nicht umgewandelt werden.');
      return { blob, type, w, h };
    }
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type));
    if (!blob) throw new Error('Das Bild konnte nicht umgewandelt werden.');
    return { blob, type, w, h };
  } finally { close(); }
}

export const isImageFile = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|heic|heif|webp|gif|bmp)$/i.test(f.name);

/**
 * Bild (Foto, Scan, Skizze) als Plan verwenden: daraus ein einseitiges PDF machen.
 * Seitengröße: Bild mit 150 dpi, aber mindestens A4 und höchstens A0 – den Maßstab misst man danach im Plan ein.
 */
export async function imageToPdf(f: File): Promise<File> {
  const p = await prepareImage(f, 5000);
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const bytes = new Uint8Array(await p.blob.arrayBuffer());
  const img = p.type === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  let w = (p.w * 72) / 150, h = (p.h * 72) / 150;
  const A4 = 842, A0 = 3370; // lange Seite in pt
  const long = Math.max(w, h);
  const k = long < A4 ? A4 / long : long > A0 ? A0 / long : 1;
  w *= k; h *= k;
  const page = doc.addPage([w, h]);
  page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  const name = f.name.replace(/\.[^.]+$/, '') || 'Bild';
  doc.setTitle(name);
  doc.setCreator('Elektroplaner');
  return new File([await doc.save()], `${name}.pdf`, { type: 'application/pdf' });
}

/** geladene Bilder je Server-id (einmal laden, dann wiederverwenden) */
const cache = new Map<number, HTMLImageElement>();
export function planImage(id: number, onLoad: () => void): HTMLImageElement | null {
  let el = cache.get(id);
  if (!el) {
    el = new window.Image();
    el.src = `/api/plan-images/${id}`;
    cache.set(id, el);
  }
  if (el.complete && el.naturalWidth) return el;
  el.addEventListener('load', onLoad, { once: true });
  return null;
}
