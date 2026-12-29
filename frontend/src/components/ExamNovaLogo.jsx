export function ExamNovaLogo({ size = 38, className = "", label }) {
  const isDecorative = !label;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={isDecorative ? undefined : "img"}
      aria-label={isDecorative ? undefined : label}
      aria-hidden={isDecorative ? "true" : undefined}
      focusable="false"
    >
      <rect
        x="1.5"
        y="1.5"
        width="37"
        height="37"
        rx="10.5"
        fill="#C6F432"
        stroke="#0F1315"
        strokeWidth="2.5"
      />
      <rect x="9.5" y="10" width="16.5" height="3.8" rx="1.9" fill="#0F1315" />
      <rect x="9.5" y="17.8" width="11" height="3.8" rx="1.9" fill="#0F1315" />
      <rect x="9.5" y="25.6" width="7.2" height="3.8" rx="1.9" fill="#0F1315" />
      <path
        d="M20.4 25.2L24.5 29.4L31.4 18"
        stroke="#0F1315"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
