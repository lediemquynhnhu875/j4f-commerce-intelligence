"use client";
import { useState } from "react";
import type { Guidance } from "@/types/api";
import { Icon } from "@/components/ui";

export function SuggestionGuide({ guidance, compact = false }: { guidance: Guidance; compact?: boolean }) {
  const [copied, setCopied] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(guidance.template ?? "");
      setCopied("Đã sao chép");
    } catch {
      setCopied("Chưa sao chép được, bạn hãy chọn và chép thủ công");
    }
  }
  const body = (
    <>
      <ol className="guide-steps">
        {guidance.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
      {guidance.template && (
        <div className="guide-template">
          <div>
            <strong>Mẫu để điền</strong>
            <button type="button" className="button subtle small" onClick={() => void copy()}>
              Sao chép
            </button>
          </div>
          <pre>{guidance.template}</pre>
          <small role="status">{copied}</small>
        </div>
      )}
      <p className="guide-done">
        <Icon name="check" size={15} />
        <span><strong>Xong khi:</strong> {guidance.done_when}</span>
      </p>
      <p className="guide-note">{guidance.note}</p>
    </>
  );
  return (
    <div className="suggestion-guide">
      <p className="guide-why">{guidance.why}</p>
      <p className="guide-meta">
        <Icon name="clock" size={14} /> {guidance.effort} · {guidance.priority_reason}
      </p>
      {compact ? (
        <details className="guide-details">
          <summary>Cách làm ({guidance.steps.length} bước)</summary>
          {body}
        </details>
      ) : body}
    </div>
  );
}
