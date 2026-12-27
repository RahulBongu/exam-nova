export function SeatGrid({
  seats = [],
  compact = false,
  columns,
  showDesk = false,
  deskLabel = "Invigilator desk",
  onSelectSeat,
  ariaLabel = "Hall seat grid",
}) {
  const style = columns
    ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
    : undefined;

  return (
    <div>
      {showDesk && <div className="hall-desk-marker">{deskLabel}</div>}
      <div
        className={`seat-matrix${compact ? " seat-matrix--compact" : ""}`}
        style={style}
        role="group"
        aria-label={ariaLabel}
      >
        {seats.map((seat) => {
          const classes = [
            "seat-tile",
            `seat-tile--${seat.state || "empty"}`,
            seat.marked ? "seat-tile--marked" : "",
            seat.selected ? "seat-tile--selected" : "",
            seat.current ? "seat-tile--current" : "",
            seat.justArrived ? "seat-tile--just-arrived" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <button
              key={seat.key}
              type="button"
              className={classes}
              onClick={onSelectSeat ? () => onSelectSeat(seat) : undefined}
              disabled={!onSelectSeat}
              aria-label={seat.ariaLabel || `Seat ${seat.label}, ${seat.state || "empty"}`}
              aria-pressed={seat.selected ? true : undefined}
              aria-current={seat.current ? "step" : undefined}
              title={seat.title || undefined}
            >
              {seat.marked && (
                <span className="seat-mark-flag" aria-hidden="true">
                  M
                </span>
              )}
              <span>{seat.label}</span>
              {seat.subLabel && <span className="seat-tile-sub">{seat.subLabel}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
