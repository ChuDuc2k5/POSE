'use client';

export function PageError() {
  return (
    <main className="account-page">
      <section className="account-card" role="alert">
        <span className="eyebrow">TẠM THỜI GIÁN ĐOẠN</span>
        <h1>Chưa thể tải trang này</h1>
        <p>Máy chủ có thể đang khởi động lại, thường mất dưới một phút. Bạn vui lòng thử lại sau giây lát.</p>
        <button type="button" className="button primary" onClick={() => window.location.reload()}>
          Thử lại
        </button>
      </section>
    </main>
  );
}
