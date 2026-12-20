import QRCode from 'qrcode';

export const QR_DEFAULT_SIZE = 220;
export const QR_MIN_SIZE = 100;
export const QR_MAX_SIZE = 1024;

export function normalizeQrSize(raw: unknown): number {
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(parsed)) {
    return QR_DEFAULT_SIZE;
  }
  if (parsed < QR_MIN_SIZE) return QR_MIN_SIZE;
  if (parsed > QR_MAX_SIZE) return QR_MAX_SIZE;
  return parsed;
}

/**
 * Renders `text` as a PNG QR code buffer, clamped to 100..1024 px (default 220).
 */
export async function generateQrPng(text: string, size: unknown = QR_DEFAULT_SIZE): Promise<Buffer> {
  const width = normalizeQrSize(size);
  return QRCode.toBuffer(text, {
    type: 'png',
    errorCorrectionLevel: 'L',
    margin: 1,
    width,
    scale: undefined,
  });
}

export const QR_USAGE_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QR Code API</title>
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; padding: 40px 20px; background: #f6f8fb; color: #1f2937; }
  main { max-width: 640px; margin: 0 auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 28px; }
  h1 { margin-top: 0; font-size: 24px; }
  h2 { font-size: 16px; margin-top: 24px; }
  code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; }
  p { line-height: 1.7; }
  a { color: #1d4ed8; }
</style>
</head>
<body>
<main>
<h1>QR 二维码 API</h1>
<p>输入参数以继续生成二维码图片（<code>image/png</code>）。</p>
<h2>参数</h2>
<p><b>text</b>：要生成二维码的文本内容（必须）</p>
<p><b>size</b>：生成二维码大小，单位像素，100–1024，默认 220</p>
<h2>示例</h2>
<p><a href="?text=https://example.com/&amp;size=220">?text=https://example.com/&amp;size=220</a></p>
<h2>在 HTML 中调用</h2>
<p>请使用当前站点地址调用此接口，例如 <code>&lt;img src="/api/qr?text=...&amp;size=220"&gt;</code>。</p>
</main>
</body>
</html>
`;
