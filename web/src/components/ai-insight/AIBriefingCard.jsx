import React from "react";

const TYPE_META = {
  risk: { label: "Risiko Stok", pill: "is-bad", cls: "is-risk" },
  opportunity: { label: "Peluang", pill: "is-good", cls: "is-opportunity" },
  operations: { label: "Operasional", pill: "is-blue", cls: "is-operations" },
  supplier: { label: "Pemasok", pill: "is-warn", cls: "is-supplier" },
};

export default function AIBriefingCard({
  briefing,
  loading,
  error,
  collapsed,
  onToggleCollapse,
  onAskAi,
  onActionSku,
}) {
  const hasHighlights = Array.isArray(briefing?.highlights) && briefing.highlights.length > 0;

  return (
    <section className="dashboard-card ai-briefing-card" aria-label="Ringkasan AI">
      <div className="ai-briefing-head">
        <div className="ai-briefing-badges">
          <span className="ai-score-pill is-good">Ringkasan AI</span>
          {briefing?.generatedAt && (
            <span className="ai-briefing-meta">
              Diperbarui{" "}
              {new Intl.DateTimeFormat("id-ID", {
                hour: "2-digit",
                minute: "2-digit",
              }).format(new Date(briefing.generatedAt))}
            </span>
          )}
        </div>
        {hasHighlights && (
          <button
            type="button"
            className="ai-detail-toggle-btn"
            aria-expanded={!collapsed}
            onClick={onToggleCollapse}
          >
            {collapsed ? `Lihat Detail (${briefing.highlights.length})` : "Sembunyikan Detail"}
          </button>
        )}
      </div>

      {loading && !briefing ? (
        <p className="ai-briefing-headline">Menyusun ringkasan kondisi stok dan pemasok...</p>
      ) : error && !briefing ? (
        <p className="ai-briefing-meta is-error" role="alert">
          Ringkasan AI belum tersedia: {error}
        </p>
      ) : briefing ? (
        <>
          <p className="ai-briefing-headline">{briefing.headline}</p>
          {!collapsed && hasHighlights && (
            <div className="ai-briefing-grid">
              {briefing.highlights.map((item, idx) => {
                const meta = TYPE_META[item.type] || TYPE_META.operations;
                return (
                  <article key={`${item.type}-${idx}`} className={`ai-briefing-item ${meta.cls}`}>
                    <div className="ai-briefing-item-top">
                      <strong>{item.title}</strong>
                      {item.impact && <span className="ai-briefing-impact">{item.impact}</span>}
                    </div>
                    <p>{item.detail}</p>
                    <div className="ai-briefing-item-foot">
                      <span className={`ai-score-pill ${meta.pill}`}>{meta.label}</span>
                      <div className="ai-briefing-item-links">
                        {item.actionSku && (
                          <button
                            type="button"
                            className="ai-ask-inline-btn"
                            onClick={() => onActionSku?.(item.actionSku)}
                          >
                            Cek {item.actionSku}
                          </button>
                        )}
                        <button
                          type="button"
                          className="ai-ask-inline-btn"
                          onClick={() =>
                            onAskAi?.(
                              `Jelaskan singkat temuan "${item.title}": ${item.detail} Apa langkah terbaiknya?`
                            )
                          }
                        >
                          Tanya AI
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <p className="ai-briefing-headline">Belum ada ringkasan AI. Klik Perbarui di atas untuk memuat analisis.</p>
      )}
    </section>
  );
}
