import type { CSSProperties } from "react";
import { openHomeDetail, openSettings } from "../../app/actions";
import { useHiatusActive } from "../../app/hiatus";
import { useStore } from "../../app/store";
import type { DomainKey } from "../../app/types";
import { DOMAINS, itemId } from "../../bridge/domains";
import type { Book, Game, Movie, Song } from "../../bridge/types";
import { cn } from "../../lib/cn";
import { BookCard } from "../cards/BookCard";
import { MusicCard } from "../cards/MusicCard";
import { PosterCard } from "../cards/PosterCard";
import { retryHomeRow } from "../../hooks/useHome";
import { useRailFlow } from "../../hooks/useRailFlow";
import { SaveSearchButton } from "../searches/SaveSearchButton";

interface HomeViewProps {
  hidden: boolean;
}

const ORDER: DomainKey[] = ["movie", "music", "book", "game"];

/** The set's build time as a short, human line. */
function builtLabel(iso: string): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const hours = Math.max(0, Math.floor((Date.now() - then) / 3600000));
  if (hours < 1) return "built just now";
  if (hours < 24) return `built ${hours} h ago`;
  return `built ${Math.floor(hours / 24)} d ago`;
}

function seedLine(seeds: { title: string }[]): string {
  const names = seeds.map((seed) => seed.title);
  if (names.length === 0) return "";
  const text =
    names.length > 1
      ? names.slice(0, -1).join(", ") + " and " + names[names.length - 1]
      : names[0];
  return "Inspired by " + text;
}

function open(form: DomainKey, item: unknown): void {
  openHomeDetail(form, item);
  window.scrollTo(0, 0);
}

function RowSkeletons() {
  return (
    <>
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="movie-card skeleton-card rail-card home-rail-card"
          style={{ "--i": index } as CSSProperties}
        >
          <div className="card-poster skeleton-poster rail-card-art" />
          <div className="card-info">
            <div className="skeleton-line skeleton-title" />
            <div className="skeleton-line skeleton-meta" />
          </div>
        </div>
      ))}
    </>
  );
}

function RowState({
  form,
  message,
  retry,
}: {
  form: DomainKey;
  message: string;
  retry: boolean;
}) {
  return (
    <div className={cn("home-row-state", retry ? "is-error" : "is-empty")}>
      <p>{message}</p>
      {retry ? (
        <button type="button" className="home-retry" onClick={() => retryHomeRow(form)}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 1-3-6.7" />
            <path d="M21 4v5h-5" />
          </svg>
          Retry
        </button>
      ) : null}
    </div>
  );
}

function RowTitle({ form }: { form: DomainKey }) {
  const mode = useStore((state) => state.home.mode);
  const query = useStore((state) => state.home.query);
  const row = useStore((state) => state.home.rows[form]);
  const label = DOMAINS[form].label;

  if (mode !== "search") return <>{label}</>;

  const q = (
    <>
      {" for "}
      <span className="home-q">"{query}"</span>
    </>
  );
  if (row.status === "loading" || row.status === "error") {
    return (
      <>
        {label}
        {q}
      </>
    );
  }
  return (
    <>
      {label} · {row.items.length}
      {q}
    </>
  );
}

function RowCards({ form, decorative }: { form: DomainKey; decorative: boolean }) {
  const row = useStore((state) => state.home.rows[form]);
  const art = useStore((state) => state.home.art);
  const busy = useStore((state) => state.home.busy);
  const mode = useStore((state) => state.home.mode);
  const query = useStore((state) => state.home.query);
  // A revealed set bumps `reveal`; folding it into each card key remounts the
  // rail so the staggered entrance replays, instead of only the cards whose own
  // id changed animating while repeats sat still.
  const reveal = useStore((state) => state.home.reveal);

  // A print in flight must not blank a row that already has cards: Surprise
  // during the launch print would otherwise replace the prepared set with
  // skeletons for the whole round. Only a row with nothing to show waits.
  if (row.status === "loading" || (busy && row.items.length === 0)) {
    return <RowSkeletons />;
  }

  if (row.status === "error") {
    return <RowState form={form} message={row.error || "Something went wrong."} retry />;
  }

  if (row.items.length === 0) {
    const noun = form === "movie" ? "films" : DOMAINS[form].emptyLabel;
    const message =
      mode === "search" ? `No ${noun} for "${query}"` : "No picks this time.";
    return <RowState form={form} message={message} retry={row.stale} />;
  }

  const artwork = (item: unknown) => art[`${form}:${itemId(DOMAINS[form], item)}`];

  switch (form) {
    case "movie":
      return (
        <>
          {(row.items as Movie[]).map((item, index) => (
            <PosterCard
              key={`${reveal}:${item.id}`}
              domain="movie"
              item={item}
              index={index}
              artwork={artwork(item)}
              onOpen={() => open(form, item)}
              rail
              decorative={decorative}
            />
          ))}
        </>
      );
    case "game":
      return (
        <>
          {(row.items as Game[]).map((item, index) => (
            <PosterCard
              key={`${reveal}:${item.id}`}
              domain="game"
              item={item}
              index={index}
              artwork={artwork(item)}
              onOpen={() => open(form, item)}
              rail
              decorative={decorative}
            />
          ))}
        </>
      );
    case "music":
      return (
        <>
          {(row.items as Song[]).map((item, index) => (
            <MusicCard
              key={`${reveal}:${item.id}`}
              item={item}
              index={index}
              artwork={artwork(item)}
              onOpen={() => open(form, item)}
              rail
              decorative={decorative}
            />
          ))}
        </>
      );
    case "book":
      return (
        <>
          {(row.items as Book[]).map((item, index) => (
            <BookCard
              key={`${reveal}:${item.workKey}`}
              item={item}
              index={index}
              artwork={artwork(item)}
              onOpen={() => open(form, item)}
              rail
              decorative={decorative}
            />
          ))}
        </>
      );
  }
}

function Row({ form, index, paused }: { form: DomainKey; index: number; paused: boolean }) {
  const stale = useStore((state) => state.home.rows[form].stale);
  const hasItems = useStore((state) => state.home.rows[form].items.length > 0);
  const ready = useStore((state) => state.home.rows[form].status === "ready");
  const { railRef, copies, flowing } = useRailFlow(index, ready && hasItems, paused);

  return (
    <section className="home-row" data-form={form}>
      <div className="home-row-head">
        <h2 className="home-row-title" data-row-title={form}>
          <RowTitle form={form} />
        </h2>
        {stale && hasItems ? (
          <button
            type="button"
            className="home-retry home-retry-inline"
            onClick={() => retryHomeRow(form)}
          >
            Retry
          </button>
        ) : null}
      </div>
      <div
        ref={railRef}
        className={cn("home-rail", flowing && "is-flowing")}
        data-rail={form}
        data-row-body={form}
        data-kind="card"
        aria-label={`${DOMAINS[form].label} picks`}
      >
        <div className="home-rail-track">
          {Array.from({ length: copies }, (_, copy) => (
            <div
              key={copy}
              className="home-rail-set"
              aria-hidden={copy > 0 || undefined}
            >
              <RowCards form={form} decorative={copy > 0} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HomeView({ hidden }: HomeViewProps) {
  const status = useStore((state) => state.home.status);
  const error = useStore((state) => state.home.error);
  const mode = useStore((state) => state.home.mode);
  const seeds = useStore((state) => state.home.seeds);
  const builtAt = useStore((state) => state.home.builtAt);
  const notice = useStore((state) => state.home.notice);
  const busy = useStore((state) => state.home.busy);
  // Hiatus hides this page without unmounting it, so the flowing rails would
  // keep scrolling scrollLeft behind the panel. Park them with the page.
  const hiatus = useHiatusActive();

  return (
    <main className={cn("home-page", hidden && "hidden")} id="homeView">
      <div className="home-wrap home-a">
        <header className="home-head">
          <div className="home-head-row">
            <div>
              <h1 className="home-title">Home</h1>
              {mode === "set" && seeds.length > 0 ? (
                <p className="home-seeds">
                  {seedLine(seeds)}
                  {builtAt ? <span className="home-built"> · {builtLabel(builtAt)}</span> : null}
                </p>
              ) : null}
            </div>
            {mode === "search" ? <SaveSearchButton scope="home" /> : null}
          </div>
          {notice ? (
            <p className="home-notice" role="status">
              {notice.includes("open Settings") ? (
                <>
                  Surprise picks need an AI key —{" "}
                  <button type="button" className="home-linkish" onClick={openSettings}>
                    open Settings
                  </button>
                </>
              ) : (
                notice
              )}
            </p>
          ) : null}
          {status === "error" ? (
            <p className="home-notice" role="status">
              {error || "Could not load Home."}
            </p>
          ) : null}
        </header>

        <div className={cn("home-rows", busy && "is-busy")}>
          {ORDER.map((form, index) => (
            <Row key={form} form={form} index={index} paused={hidden || hiatus} />
          ))}
        </div>
      </div>
    </main>
  );
}
