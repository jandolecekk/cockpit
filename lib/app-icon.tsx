import { ImageResponse } from "next/og";

/** The app icon (Dock, home screen, favicon): the header's dial mark, full-bleed on dark. */
export function appIcon(px: number) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0d1117",
        }}
      >
        <svg width={px * 0.62} height={px * 0.62} viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="8" stroke="#f0f6fc" strokeWidth="1.8" />
          <path d="M12 12l4.2-4.6" stroke="#f0f6fc" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="12" cy="12" r="1.7" fill="#f0f6fc" />
        </svg>
      </div>
    ),
    { width: px, height: px },
  );
}
