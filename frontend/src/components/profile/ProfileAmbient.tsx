import type { CSSProperties } from "react";
import type { BannerTint } from "./bannerAmbient";

function layerKey(tint: BannerTint): string {
  return `${tint.deep}|${tint.tint}|${tint.wash}`;
}

function AmbientLayer({ tint, current }: { tint: BannerTint; current: boolean }) {
  return (
    <div
      className={"profile-ambient-layer" + (current ? " profile-ambient-layer-current" : "")}
      style={
        {
          "--profile-ambient-deep": tint.deep,
          "--profile-ambient-tint": tint.tint,
        } as CSSProperties
      }
    >
      {tint.wash ? (
        <div
          className="profile-ambient-wash"
          style={{ backgroundImage: `url("${tint.wash}")` }}
        />
      ) : null}
      <div className="profile-ambient-glow" />
    </div>
  );
}

/**
 * The fixed page wash behind the profile view, built from the banner's own
 * colours. The replaced sample stays underneath while the new one fades in,
 * so image swaps and live clip samples cross-fade alike. With no sample
 * nothing renders and the active theme's backdrop shows through.
 */
export function ProfileAmbient({
  tint,
  previous = null,
}: {
  tint: BannerTint | null;
  previous?: BannerTint | null;
}) {
  if (!tint) return null;
  const under = previous && layerKey(previous) !== layerKey(tint) ? previous : null;
  return (
    <div className="profile-ambient" aria-hidden="true">
      {under ? <AmbientLayer key={layerKey(under)} tint={under} current={false} /> : null}
      <AmbientLayer key={layerKey(tint)} tint={tint} current />
      <div className="profile-ambient-scrim" />
    </div>
  );
}
