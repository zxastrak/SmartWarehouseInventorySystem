import React from "react";
import Icon from "./DashboardIcon.jsx";

export default function MetricCard({
  label,
  value,
  icon = "box",
  tone = "green",
  caption = null,
  unit = null,
}) {
  return (
    <div className={`susuno-metric-card susuno-tone-${tone}`}>
      <div className="susuno-metric-text">
        <h2>{label}</h2>
        <div className="susuno-metric-val-row">
          <strong>{value}</strong>
          {unit && <span className="susuno-metric-unit">{unit}</span>}
        </div>
        {caption && <small className="susuno-metric-caption">{caption}</small>}
      </div>
      <span className="susuno-metric-icon" aria-hidden="true">
        <Icon name={icon} size={28} />
      </span>
    </div>
  );
}
