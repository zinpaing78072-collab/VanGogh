import type { Game, Movie } from "../../bridge/types";
import { gameCardDraft, movieCardDraft } from "../../lib/library";
import { cn } from "../../lib/cn";
import { CardArtwork, CardShell } from "./CardShell";
import { CardSaveActions } from "./CardSaveActions";
import { PosterPlaceholder } from "./Placeholder";

interface PosterCardProps {
  domain: "movie" | "game";
  item: Movie | Game;
  index: number;
  artwork?: string;
  onOpen: () => void;
  rail?: boolean;
  /** A duplicate Home copy: painted for the loop, outside the tab order. */
  decorative?: boolean;
}

/** The portrait-poster shape shared by movies and games. */
export function PosterCard({
  domain,
  item,
  index,
  artwork,
  onOpen,
  rail,
  decorative = false,
}: PosterCardProps) {
  const movie = item as Movie;
  const game = item as Game;
  const title = movie.title || game.game_title || "Untitled";
  const year = movie.year || (game.release_date ? game.release_date.slice(0, 4) : "–");
  const genre = item.genre || "";

  return (
    <CardShell
      className={domain === "game" ? "game-card" : ""}
      index={index}
      identity={{ [`data-${domain}-id`]: String(item.id) }}
      onOpen={onOpen}
      rail={rail}
    >
      <CardSaveActions
        form={domain}
        id={String(item.id)}
        title={title}
        build={() => (domain === "game" ? gameCardDraft(game) : movieCardDraft(movie))}
        decorative={decorative}
      />
      <CardArtwork
        className={cn("card-poster", rail && "rail-card-art")}
        alt={`${title} poster`}
        dataUri={artwork}
        placeholder={<PosterPlaceholder />}
      />
      <div className="card-info">
        <div className="card-title">{title}</div>
        <div className="card-meta">
          <span className="card-meta-item">{year}</span>
          <span className="card-meta-item">{genre}</span>
          {domain === "game" ? (
            // TheGamesDB carries an age rating, not a score, so the game card
            // shows that string and no star (the star would always read "–").
            game.ageRating ? <span className="card-meta-item">{game.ageRating}</span> : null
          ) : (
            <span className="card-meta-item card-rating">
              ★ {movie.rating ? movie.rating.toFixed(1) : "–"}
            </span>
          )}
        </div>
      </div>
    </CardShell>
  );
}
