import { ImageResponse } from 'next/og';

export const alt = 'TERAVA — Bất động sản, dữ liệu & AI';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        background: '#F1EEE8',
        color: '#1B1B19',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        justifyContent: 'center',
        padding: '72px 86px',
        width: '100%',
      }}
    >
      <div style={{ color: '#9E2F20', fontSize: 34, fontWeight: 700, letterSpacing: 8 }}>TERAVA</div>
      <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -3, marginTop: 38 }}>Bất động sản.</div>
      <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -3 }}>Dữ liệu. AI.</div>
      <div style={{ color: '#625E57', fontSize: 28, marginTop: 34 }}>
        Không gian làm việc thống nhất cho bất động sản hiện đại.
      </div>
      <div style={{ background: '#9E2F20', height: 8, marginTop: 58, width: 112 }} />
    </div>,
    size,
  );
}
