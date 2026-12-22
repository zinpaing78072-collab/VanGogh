import { useState, type ReactNode } from "react";
import { backToBrowse, detailStateFor, openDetail } from "../../../app/actions";
import { useStore } from "../../../app/store";
import type { Game, GameDetail, LibraryDraft, RelatedGame } from "../../../bridge/types";
import { cn } from "../../../lib/cn";
import { gameDraft } from "../../../lib/library";
import { draftOfGame, gameKey } from "../../../lib/myGames";
import { secureLink } from "../../../lib/format";
import { useEscape } from "../../../hooks/useEscape";
import { useSavedItem } from "../../../hooks/useLibrary";
import { useMyGame, type MyGameEntry } from "../../../hooks/useMyGames";
import { CollectionMenuButton } from "../CollectionMenuButton";

/**
 * Game detail: the cinematic discovery layout.
 *
 * A full-bleed fanart stage holds the boxart, identity, score, and actions; a
 * floating four-cell stat band overlaps its lower edge; then a sticky record
 * rail sits beside the editorial article (pull quote, overview, screenshot
 * mosaic with a lightbox, platforms and specs) and the related-games rail.
 * Artwork streams by slot: boxart, hero, still:<i>, related:<id>.
 */

const GAME_ICON = (
  <svg
    width="48"
    height="48"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="6" y1="11" x2="10" y2="11" />
    <line x1="8" y1="9" x2="8" y2="13" />
    <line x1="15" y1="12" x2="15.01" y2="12" />
    <line x1="18" y1="10" x2="18.01" y2="10" />
    <path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59l-.9 8A4 4 0 0 0 5.78 21h1.2a2 2 0 0 0 1.79-1.1l.87-1.9h4.72l.87 1.9A2 2 0 0 0 17.02 21h1.2a4 4 0 0 0 3.98-4.41l-.9-8A4 4 0 0 0 17.32 5z" />
  </svg>
);

/** The small glyph at the top of each key-fact card. */
const STAT_ICONS: Record<string, ReactNode> = {
  released: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="2.5" />
      <path d="M16 3v4M8 3v4M3 10.5h18" />
      <path d="M7.5 14h3M7.5 17.5h3M13.5 14h3" />
    </svg>
  ),
  score: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
    </svg>
  ),
  rating: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 3v5.2c0 4.3-2.9 8.1-7 9.8-4.1-1.7-7-5.5-7-9.8V6z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  ),
  players: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 20v-1.6a3.4 3.4 0 0 0-3.4-3.4H6.4A3.4 3.4 0 0 0 3 18.4V20" />
      <circle cx="9.5" cy="7.5" r="3.5" />
      <path d="M21 20v-1.6a3.4 3.4 0 0 0-2.6-3.3M15.5 4.1a3.5 3.5 0 0 1 0 6.8" />
    </svg>
  ),
  platform: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="4" width="19" height="13" rx="2.2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  ),
};

/**
 * A compact, brand-neutral mark for a platform name. The record carries names,
 * not logos, so a short monogram keeps the platform tiles scannable without
 * inventing artwork or shipping a trademarked icon set.
 */
function platformMark(name: string): string {
  const value = String(name || "").toLowerCase();
  if (value.includes("playstation")) return "PS";
  if (value.includes("xbox")) return "XB";
  if (value.includes("switch")) return "NS";
  if (value.includes("nintendo")) return "NT";
  if (value.includes("windows") || value === "pc" || value.startsWith("pc ")) return "PC";
  if (value.includes("mac") || value.includes("os x")) return "MAC";
  if (value.includes("linux")) return "LX";
  if (value.includes("android")) return "AND";
  if (value.includes("ios") || value.includes("iphone") || value.includes("ipad")) return "iOS";
  if (value.includes("quest") || value.includes("oculus")) return "VR";
  if (value.includes("stadia")) return "STD";
  if (value.includes("sega")) return "SEG";
  if (value.includes("atari")) return "ATR";
  if (value.includes("commodore")) return "C64";
  if (value.includes("web")) return "WEB";
  return "GEN";
}

/** "2018-08-01" → { year: "2018", day: "August 1", full: "Aug 1, 2018" }. */
function released(value: string | null | undefined): { year: string; day: string; full: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) {
    return { year: "", day: "", full: value ? String(value) : "" };
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return {
    year: match[1] ?? "",
    day: date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }),
    full: date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }),
  };
}

/** The first sentence of the overview, used as the opening pull quote. */
function firstSentence(text: string | null | undefined): string {
  const value = String(text || "").trim();
  const match = /^[\s\S]*?[.!?](?=\s|$)/.exec(value);
  return match ? match[0].trim() : value;
}

/** Keep authored paragraphs, else group sentences into readable ones. */
function paragraphsOf(text: string | null | undefined): string[] {
  const value = String(text || "").trim();
  if (!value) return [];
  const authored = value
    .split(/\r?\n\s*\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (authored.length > 1) return authored;

  const sentences = value.match(/[^.!?]+[.!?]+["')\]]*\s*/g) || [value];
  const chunks: string[] = [];
  let current = "";
  sentences.forEach((sentence) => {
    if (current && (current + sentence).length > 430) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
  });
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

/** "M - Mature 17+" → { big: "M", small: "Mature 17+" }. */
function ratingParts(rating: string | null | undefined): { big: string; small: string } {
  const value = String(rating || "").trim();
  if (!value) return { big: "–", small: "" };
  const match = /^([A-Z0-9+]{1,3})\s*-\s*(.+)$/.exec(value);
  if (match) return { big: match[1] ?? "", small: match[2] ?? "" };
  return { big: value, small: "" };
}

function playersText(players: number): string {
  const n = Number(players) || 0;
  if (n <= 0) return "";
  return n === 1 ? "1 player" : n + " players";
}

function metaLine(detail: GameDetail): string[] {
  const parts: string[] = [];
  const release = released(detail.releaseDate);
  if (release.year) parts.push("Released " + release.full);
  if (detail.players > 0) parts.push(playersText(detail.players));
  if ((detail.platforms || []).length) parts.push(detail.platforms.join(", "));
  return parts;
}

/** The numeric IGDB score lives in the facts sheet as label "Rating" ("87/100"). */
function scoreParts(detail: GameDetail): { value: string; scale: string } | null {
  const raw = (detail.facts || [])
    .find((fact) => fact.label === "Rating")
    ?.value?.trim();
  if (!raw) return null;
  const [value, scale] = raw.split("/");
  return {
    value: (value || raw).trim(),
    scale: scale ? "/" + scale.trim() : "",
  };
}

/** Where the public record lives, so the label follows the real source. */
function recordSource(recordUrl: string): string {
  try {
    const host = new URL(recordUrl).hostname.toLowerCase();
    if (host.includes("igdb")) return "IGDB";
    if (host.includes("thegamesdb")) return "TheGamesDB";
  } catch {
    // A blank or malformed link simply falls through to the generic label.
  }
  return "Record";
}

/** One streamed artwork slot: image when it arrives, placeholder otherwise. */
function SlotArt({
  uri,
  alt,
  imageClass,
  placeholder,
  placeholderClass,
  children,
  placeholderTag = "div",
}: {
  uri: string;
  alt: string;
  imageClass: string;
  placeholder: ReactNode;
  placeholderClass?: string;
  children?: ReactNode;
  placeholderTag?: "div" | "span";
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const show = Boolean(uri) && failedUri !== uri;

  const mark =
    placeholderTag === "span" ? (
      <span className={cn("poster-placeholder", placeholderClass, show && "hidden")}>
        {placeholder}
      </span>
    ) : (
      <div className={cn("poster-placeholder", placeholderClass, show && "hidden")}>
        {placeholder}
      </div>
    );

  return (
    <>
      <img
        className={cn(imageClass, !show && "hidden")}
        alt={alt}
        src={show ? uri : undefined}
        onError={() => setFailedUri(uri)}
      />
      {mark}
      {children}
    </>
  );
}

function BackRow() {
  return (
    <div className="game-back-row">
      <button
        type="button"
        className="game-back"
        data-action="back"
        onClick={() => backToBrowse("game")}
      >
        <span aria-hidden="true">←</span> Back
      </button>
    </div>
  );
}

function Chip({ value, quiet }: { value: ReactNode; quiet?: boolean }) {
  if (value === "" || value == null) return null;
  return <span className={cn("game-chip", quiet && "quiet")}>{value}</span>;
}

function Hero({
  detail,
  art,
  watchlist,
  favorite,
  collectionIds,
  build,
  myGame,
  onWatchlist,
  onFavorite,
}: {
  detail: GameDetail;
  art: Record<string, string>;
  watchlist: boolean;
  favorite: boolean;
  collectionIds: number[];
  build: () => LibraryDraft;
  myGame: MyGameEntry;
  onWatchlist: () => void;
  onFavorite: () => void;
}) {
  const release = released(detail.releaseDate);
  const rating = ratingParts(detail.rating);
  const meta = metaLine(detail);
  const studio = (
    detail.developers && detail.developers.length ? detail.developers : detail.publishers || []
  ).join(" · ");
  const record = secureLink(detail.recordUrl);
  const youtube = secureLink(detail.youtubeUrl);
  const score = scoreParts(detail);
  const source = recordSource(record);

  return (
    <section className="game-hero" aria-labelledby="gameTitle">
      <HeroFanart uri={art.hero || ""} />
      <div className="game-hero-cover" data-slot="boxart">
        <SlotArt
          uri={art.boxart || ""}
          alt={`Boxart of ${detail.title}`}
          imageClass="game-cover-img"
          placeholder={GAME_ICON}
          placeholderClass="game-cover-placeholder"
          placeholderTag="span"
        />
      </div>
      <div className="game-hero-copy">
        <div className="game-hero-title">
          <div className="game-hero-overline">
            <p className="game-kicker">
              {release.year ? <Chip value={release.year} /> : null}
            </p>
            {studio ? <p className="game-eyebrow">{studio}</p> : null}
          </div>
          <h1 className="game-title" id="gameTitle">
            {detail.title}
          </h1>
        </div>
        <p className="game-lede">
          {firstSentence(detail.overview) || "No overview available."}
        </p>
        {meta.length ? (
          <div className="game-meta-row">
            {meta.map((part) => (
              <span key={part}>{part}</span>
            ))}
          </div>
        ) : null}
        <div className="game-hero-tags">
          <div className="game-chips">
            {(detail.genres || []).map((name) => (
              <Chip key={name} value={name} />
            ))}
            {rating.big !== "–" ? <Chip value={detail.rating} quiet /> : null}
          </div>
          {score ? (
            <div className="game-score-badge">
              <span className="game-score-label">Score</span>
              <strong className="game-score-value">{score.value}</strong>
              {score.scale ? <span className="game-score-scale">{score.scale}</span> : null}
            </div>
          ) : null}
        </div>
        <div className="game-actions">
          <button
            type="button"
            className={cn("game-action game-action-primary", watchlist && "active")}
            data-action="watchlist"
            aria-pressed={watchlist}
            onClick={onWatchlist}
          >
            <span aria-hidden="true">{watchlist ? "✓" : "+"}</span>{" "}
            {watchlist ? "Saved" : "Save"}
          </button>
          <button
            type="button"
            className={cn("game-action game-action-mygames", myGame.added && "active")}
            data-action="my-games"
            aria-pressed={myGame.added}
            disabled={myGame.busy || myGame.added}
            onClick={myGame.add}
          >
            <span aria-hidden="true">{myGame.added ? "✓" : "▣"}</span>{" "}
            {myGame.added ? "In My Games" : "Add to My Games"}
          </button>
          <button
            type="button"
            className={cn("game-action", favorite && "active")}
            data-action="favorite"
            aria-pressed={favorite}
            onClick={onFavorite}
          >
            <span aria-hidden="true">{favorite ? "♥" : "♡"}</span> Favorite
          </button>
          <CollectionMenuButton
            className="game-action"
            title={detail.title}
            collectionIds={collectionIds}
            build={build}
          />
          {youtube ? (
            <a
              className="game-action"
              href={youtube}
              target="_blank"
              rel="noopener noreferrer"
            >
              Watch trailer <span aria-hidden="true">↗</span>
            </a>
          ) : null}
          {record ? (
            <a
              className="game-action"
              href={record}
              target="_blank"
              rel="noopener noreferrer"
            >
              {source} <span aria-hidden="true">↗</span>
            </a>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function HeroFanart({ uri }: { uri: string }) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const show = Boolean(uri) && failedUri !== uri;
  return (
    <img
      className={cn("game-hero-bg", !show && "hidden")}
      data-slot="hero"
      alt=""
      src={show ? uri : undefined}
      onError={() => setFailedUri(uri)}
    />
  );
}

/** The score's circular progress ring, filled from the real rating pair. */
function ScoreRing({ value, scale }: { value: string; scale: string }) {
  const numeric = Number(value);
  const max = Number(scale.replace("/", "")) || 100;
  const ratio =
    Number.isFinite(numeric) && max > 0 ? Math.min(1, Math.max(0, numeric / max)) : 0;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;

  return (
    <span className="game-score-ring">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="game-score-track" cx="32" cy="32" r={radius} />
        <circle
          className="game-score-progress"
          cx="32"
          cy="32"
          r={radius}
          strokeDasharray={circumference.toFixed(2) + " " + circumference.toFixed(2)}
          strokeDashoffset={(circumference * (1 - ratio)).toFixed(2)}
          transform="rotate(-90 32 32)"
        />
      </svg>
      <span className="game-score-figure">
        <strong>{value}</strong>
        <span>{scale}</span>
      </span>
    </span>
  );
}

function Stat({
  label,
  tone,
  children,
}: {
  label: string;
  tone: string;
  children: ReactNode;
}) {
  return (
    <div className="game-stat" data-stat={tone}>
      <div className="game-stat-head">
        <span className="game-stat-icon" aria-hidden="true">
          {STAT_ICONS[tone] ?? STAT_ICONS.platform}
        </span>
        <dt>{label}</dt>
      </div>
      <dd>{children}</dd>
    </div>
  );
}

function StatBand({ detail }: { detail: GameDetail }) {
  const release = released(detail.releaseDate);
  const rating = ratingParts(detail.rating);
  const score = scoreParts(detail);
  const platforms = detail.platforms || [];
  const showScore = Boolean(score) && rating.big === "–";
  const source = recordSource(secureLink(detail.recordUrl));

  return (
    <dl className="game-stat-band" aria-label="Key facts">
      <Stat tone="released" label="Released">
        {release.year ? (
          <>
            <span className="game-stat-value">{release.year}</span>
            {release.day ? <small>{release.day}</small> : null}
          </>
        ) : (
          <span className="game-stat-na">Not available</span>
        )}
      </Stat>
      {showScore && score ? (
        <Stat tone="score" label="Score">
          <span className="game-score-line">
            <ScoreRing value={score.value} scale={score.scale} />
            <span className="game-score-caption">{source} rating</span>
          </span>
        </Stat>
      ) : rating.big !== "–" ? (
        <Stat tone="rating" label="Age rating">
          <span className="game-rating-line">
            <span className="game-rating-badge">{rating.big}</span>
            {rating.small ? <span className="game-rating-caption">{rating.small}</span> : null}
          </span>
        </Stat>
      ) : (
        <Stat tone="rating" label="Age rating">
          <span className="game-stat-na">Not available</span>
        </Stat>
      )}
      <Stat tone="players" label="Players">
        {detail.players > 0 ? (
          <>
            <span className="game-stat-value">{detail.players}</span>
            <small>{detail.players === 1 ? "player" : "players"}</small>
          </>
        ) : (
          <span className="game-stat-na">Not available</span>
        )}
      </Stat>
      <Stat tone="platform" label="Platform">
        {platforms.length ? (
          <span className="game-platform-list">
            {platforms.map((name) => (
              <span className="game-platform-badge" key={name}>
                <span className="game-platform-glyph" aria-hidden="true">
                  {platformMark(name)}
                </span>
                <span>{name}</span>
              </span>
            ))}
          </span>
        ) : (
          <span className="game-stat-na">Not available</span>
        )}
      </Stat>
    </dl>
  );
}

function Rail({
  detail,
  onJumpStills,
}: {
  detail: GameDetail;
  onJumpStills: () => void;
}) {
  const facts = detail.facts || [];
  const record = secureLink(detail.recordUrl);
  const source = recordSource(record);
  const stills = (detail.stillUrls || []).length;

  return (
    <aside className="game-rail" aria-label="The record">
      <div className="game-panel">
        <div className="game-panel-head">
          <h2>The record</h2>
          <span className="game-panel-sub">{source}</span>
        </div>
        <dl className="game-facts">
          {facts.length ? (
            facts.map((fact, index) => (
              <div key={index}>
                <dt>{fact.label}</dt>
                <dd className={cn(/^(Game ID)$/.test(fact.label) && "mono")}>{fact.value}</dd>
              </div>
            ))
          ) : (
            <div>
              <dt>Record</dt>
              <dd className="muted">No fields available.</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="game-rail-actions">
        {record ? (
          <a
            className="game-rail-link"
            href={record}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span aria-hidden="true">↗</span>
            {source} record
          </a>
        ) : null}
        {stills ? (
          <a
            className="game-rail-link"
            href="#gameStills"
            data-action="jump-stills"
            onClick={(event) => {
              event.preventDefault();
              onJumpStills();
            }}
          >
            <span aria-hidden="true">□</span>Jump to the stills
          </a>
        ) : null}
      </div>
    </aside>
  );
}

function Overview({ detail }: { detail: GameDetail }) {
  const paragraphs = paragraphsOf(detail.overview);
  const quote = firstSentence(detail.overview);
  return (
    <section className="game-section" aria-labelledby="gameOverviewHeading">
      {quote ? (
        <blockquote className="game-opening">
          <p>&ldquo;{quote}&rdquo;</p>
        </blockquote>
      ) : null}
      <header className="game-section-head">
        <div className="game-section-heading">
          <p className="game-kicker">Synopsis</p>
          <h2 className="game-section-title" id="gameOverviewHeading">
            Overview
          </h2>
        </div>
      </header>
      <div className="game-prose">
        {paragraphs.length ? (
          paragraphs.map((part, index) => <p key={index}>{part}</p>)
        ) : (
          <p className="muted">No overview available.</p>
        )}
      </div>
    </section>
  );
}

function Stills({
  detail,
  art,
  onOpen,
}: {
  detail: GameDetail;
  art: Record<string, string>;
  onOpen: (index: number) => void;
}) {
  const stills = detail.stillUrls || [];
  if (!stills.length) return null;
  const mosaic = stills.length === 3 || stills.length === 5;
  return (
    <section className="game-section" id="gameStills" aria-labelledby="gameStillsHeading">
      <header className="game-section-head">
        <div className="game-section-heading">
          <p className="game-kicker">Gallery</p>
          <h2 className="game-section-title" id="gameStillsHeading">
            Screenshots
          </h2>
        </div>
        <span className="game-count">
          {stills.length} {stills.length === 1 ? "shot" : "shots"}
        </span>
      </header>
      <div
        className={cn(
          "game-stills",
          stills.length === 1 && "single",
          mosaic && "mosaic"
        )}
      >
        {stills.map((_url, index) => (
          <figure key={index} className="game-still" data-slot={`still:${index}`}>
            <button
              type="button"
              className="game-still-open"
              data-action="still"
              data-index={index}
              aria-label={`Enlarge screenshot ${index + 1} of ${stills.length}`}
              onClick={() => onOpen(index)}
            >
              <SlotArt
                uri={art[`still:${index}`] || ""}
                alt={`${detail.title} screenshot ${index + 1}`}
                imageClass="game-still-img"
                placeholder={GAME_ICON}
                placeholderClass="game-still-placeholder"
                placeholderTag="span"
              />
            </button>
            <figcaption>Screenshot {index + 1}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function PlatformsAndPlay({ detail }: { detail: GameDetail }) {
  const platforms = detail.platforms || [];
  const spec = [
    ["Players", detail.players > 0 ? playersText(detail.players) : ""],
    ["Release", detail.releaseDate || ""],
    ["Genres", (detail.genres || []).join(" · ")],
    ["Age rating", detail.rating || ""],
  ].filter((pair) => pair[1]);
  if (!platforms.length && !spec.length) return null;

  return (
    <section className="game-section" aria-labelledby="gamePlayHeading">
      <header className="game-section-head">
        <div className="game-section-heading">
          <p className="game-kicker">Compatibility</p>
          <h2 className="game-section-title" id="gamePlayHeading">
            Platforms
          </h2>
        </div>
      </header>
      {platforms.length ? (
        <div className="game-platform-grid">
          {platforms.map((name) => (
            <div key={name} className="game-platform-tile">
              <span className="game-platform-mark" aria-hidden="true">
                {platformMark(name)}
              </span>
              <span>
                <b>{name}</b>
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {spec.length ? (
        <div className="game-spec-block">
          <h3 className="game-spec-title">Game details</h3>
          <dl className="game-spec-grid">
            {spec.map(([label, value]) => (
              <div key={label} className="game-spec-row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </section>
  );
}

function Related({ detail, art }: { detail: GameDetail; art: Record<string, string> }) {
  const related = detail.related || [];
  if (!related.length) return null;
  const kicker =
    detail.relatedSource === "series"
      ? "Same series"
      : detail.relatedSource === "similar"
        ? "Players also liked"
        : "From the catalogue";

  return (
    <section className="game-related" aria-labelledby="gameRelatedHeading">
      <header className="game-section-head">
        <div className="game-section-heading">
          <p className="game-kicker">{kicker}</p>
          <h2 className="game-section-title" id="gameRelatedHeading">
            More games
          </h2>
        </div>
        <span className="game-count">
          {related.length} {related.length === 1 ? "title" : "titles"}
        </span>
      </header>
      <div className="game-related-row">
        {related.map((game: RelatedGame) => {
          const meta = [game.year ? String(game.year) : "", game.rating, game.genre]
            .filter(Boolean)
            .join(" · ");
          return (
            <button
              key={game.id}
              type="button"
              className="game-rel-card rail-card"
              data-action="related"
              data-id={String(game.id)}
              data-title={game.title || ""}
              onClick={() =>
                openDetail("game", { id: Number(game.id), title: game.title })
              }
            >
              <span className="game-rel-poster rail-card-art" data-slot={`related:${String(game.id)}`}>
                <SlotArt
                  uri={art[`related:${String(game.id)}`] || ""}
                  alt={`${game.title || ""} boxart`}
                  imageClass="game-rel-img"
                  placeholder={GAME_ICON}
                  placeholderClass="game-rel-placeholder"
                  placeholderTag="span"
                />
              </span>
              <span className="game-rel-title">{game.title || "Untitled"}</span>
              <span className="game-rel-meta">{meta || "–"}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Lightbox({
  still,
  onClose,
}: {
  still: { src: string; alt: string; caption: string } | null;
  onClose: () => void;
}) {
  const open = still !== null;
  useEscape(onClose, open);

  return (
    <div
      className={cn("game-lightbox", !open && "hidden")}
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot"
      data-lightbox-open={open ? "true" : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <button
        type="button"
        className="game-lightbox-close"
        data-action="close-lightbox"
        aria-label="Close screenshot"
        onClick={onClose}
      >
        ×
      </button>
      <figure>
        <img className="game-lightbox-img" alt={still?.alt || ""} src={still?.src} />
        <figcaption className="game-lightbox-caption">{still?.caption || ""}</figcaption>
      </figure>
    </div>
  );
}

function ReadyMarkup({ detail, art }: { detail: GameDetail; art: Record<string, string> }) {
  const saved = useSavedItem("game", String(detail.id), () => gameDraft(detail));
  // The pill reads the My Games index, not My Lists: the two libraries are
  // separate, and adding to one never adds to the other.
  const myGame = useMyGame(gameKey(detail.id), () => draftOfGame(detail));
  const [lightbox, setLightbox] = useState<{ src: string; alt: string; caption: string } | null>(
    null
  );
  const source = recordSource(secureLink(detail.recordUrl));

  const openStill = (index: number) => {
    const src = art[`still:${index}`] || "";
    if (!src) return;
    setLightbox({
      src,
      alt: `${detail.title} screenshot ${index + 1}`,
      caption: `Screenshot ${index + 1} · ${source}`,
    });
  };

  return (
    <>
      <BackRow />
      <Hero
        detail={detail}
        art={art}
        watchlist={saved.watchlist}
        favorite={saved.favorite}
        collectionIds={saved.collectionIds}
        build={() => gameDraft(detail)}
        myGame={myGame}
        onWatchlist={saved.toggleWatchlist}
        onFavorite={saved.toggleFavorite}
      />
      <StatBand detail={detail} />
      <div className="game-body">
        <Rail
          detail={detail}
          onJumpStills={() => {
            document
              .getElementById("gameStills")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
        <article className="game-article">
          <Overview detail={detail} />
          <Stills detail={detail} art={art} onOpen={openStill} />
          <PlatformsAndPlay detail={detail} />
        </article>
      </div>
      <Related detail={detail} art={art} />
      <Lightbox still={lightbox} onClose={() => setLightbox(null)} />
    </>
  );
}

function SkeletonLines({ count, step, start }: { count: number; step: number; start: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className="skeleton-line"
          style={{ width: start - index * step + "%" }}
        />
      ))}
    </>
  );
}

type GameLike = Partial<Game> & { title?: string };

function gameTitle(game: GameLike): string {
  return game.game_title || game.title || "Untitled";
}

function LoadingMarkup({ game }: { game: GameLike }) {
  const year = released(game.release_date).year;
  return (
    <>
      <BackRow />
      <section className="game-hero loading" aria-busy="true">
        <div className="game-hero-cover">
          <span className="poster-placeholder game-cover-placeholder">{GAME_ICON}</span>
        </div>
        <div className="game-hero-copy">
          <div className="game-hero-title">
            <div className="game-hero-overline">
              <p className="game-kicker">{year ? <Chip value={year} /> : null}</p>
            </div>
            <h1 className="game-title">{game.game_title || game.title || "Loading"}</h1>
          </div>
          <p className="game-lede">Loading the record…</p>
          <div className="game-loading-lines">
            <div className="skeleton-line" style={{ width: "72%" }} />
            <div className="skeleton-line" style={{ width: "48%" }} />
          </div>
        </div>
      </section>
      <dl className="game-stat-band game-stat-band-skeleton" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="game-stat game-stat-skeleton">
            <div className="skeleton-line" style={{ width: "42%" }} />
            <div className="skeleton-line" style={{ width: "72%", height: 16 }} />
          </div>
        ))}
      </dl>
      <div className="game-body">
        <aside className="game-rail">
          <div className="game-panel">
            <div className="game-panel-head">
              <h2>The record</h2>
            </div>
            <div className="game-skeleton">
              <SkeletonLines count={6} step={7} start={76} />
            </div>
          </div>
        </aside>
        <article className="game-article">
          <section className="game-section">
            <div className="game-skeleton">
              <SkeletonLines count={5} step={9} start={94} />
            </div>
          </section>
        </article>
      </div>
    </>
  );
}

function ErrorMarkup({ game, error }: { game: GameLike; error: string }) {
  return (
    <>
      <BackRow />
      <div className="game-error" role="alert">
        <span className="game-error-mark" aria-hidden="true">
          !
        </span>
        <h1 className="game-title">{gameTitle(game)}</h1>
        <p>Could not load this game&apos;s details: {error || "unknown error"}</p>
        <button
          type="button"
          className="game-back game-retry"
          data-action="retry"
          onClick={() => openDetail("game", game)}
        >
          <span aria-hidden="true">↻</span> Try again
        </button>
      </div>
    </>
  );
}

export function GameDetailView() {
  const detailState = useStore((state) => detailStateFor<GameDetail>(state, "game"));
  if (!detailState) return null;

  const game = (detailState.item ?? null) as GameLike | null;
  const detail = detailState.detail;

  if (detailState.status === "loading") {
    return <LoadingMarkup game={game ?? {}} />;
  }
  if (detailState.status === "error" || !detail) {
    return (
      <ErrorMarkup game={game ?? {}} error={detailState.error || "unknown error"} />
    );
  }

  return <ReadyMarkup detail={detail} art={detailState.art} />;
}
