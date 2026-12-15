type Props = {
  label?: string;
  variant?: "rows" | "overview" | "cards" | "analysis";
};

export function WorkspaceSkeleton({ label = "Đang tải dữ liệu…", variant = "rows" }: Props) {
  const cards = variant === "cards" || variant === "overview";
  return (
    <div role="status" className={`workspace-skeleton workspace-skeleton-${variant}`}>
      <span className="skeleton-label">{label}</span>
      {cards && (
        <div className="skeleton-cards" aria-hidden="true">
          {[1, 2, 3].map((key) => <div key={key}><i /><i /><i /></div>)}
        </div>
      )}
      {variant !== "cards" && (
        <div className="skeleton-rows" aria-hidden="true">
          {[1, 2, 3, 4].map((key) => (
            <div key={key}><i /><i /><i /></div>
          ))}
        </div>
      )}
    </div>
  );
}
