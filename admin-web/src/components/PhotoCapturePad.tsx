import { ChangeEvent, useRef, useState } from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';

interface PhotoCapturePadProps {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
}

async function compressImageToSmallJpeg(file: File, maxDim = 640, quality = 0.52): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}

export function PhotoCapturePad({ value, onChange }: PhotoCapturePadProps) {
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const [compressing, setCompressing] = useState(false);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressing(true);
    try {
      const compressed = await compressImageToSmallJpeg(file);
      onChange(compressed);
    } catch {
      const reader = new FileReader();
      reader.onload = () => onChange(typeof reader.result === 'string' ? reader.result : null);
      reader.readAsDataURL(file);
    } finally {
      setCompressing(false);
    }
  };

  const kbSize = value ? Math.round((value.length * 0.75) / 1024) : 0;

  return (
    <div
      style={{
        border: '1px dashed var(--border, #cbd5e1)',
        borderRadius: 8,
        padding: 8,
        background: '#f8fafc',
      }}
    >
      <input
        ref={uploadRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFile}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handleFile}
      />
      <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="row-gap">
          <button
            type="button"
            className="btn"
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => cameraRef.current?.click()}
            disabled={compressing}
          >
            <Camera size={14} /> Capture Photo
          </button>
          <button
            type="button"
            className="btn"
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => uploadRef.current?.click()}
            disabled={compressing}
          >
            <Upload size={14} /> Upload Photo
          </button>
        </div>
        {value && (
          <div className="row-gap">
            <span style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>~{kbSize} KB</span>
            <button
              type="button"
              className="btn btn-danger"
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() => onChange(null)}
            >
              <Trash2 size={12} /> Clear Photo
            </button>
          </div>
        )}
      </div>
      {compressing && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>Compressing photo...</div>}
      {value && !compressing && (
        <div style={{ marginTop: 8 }}>
          <img
            src={value}
            alt="Payment proof"
            style={{ maxHeight: 96, maxWidth: '100%', objectFit: 'contain', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff' }}
          />
        </div>
      )}
    </div>
  );
}
