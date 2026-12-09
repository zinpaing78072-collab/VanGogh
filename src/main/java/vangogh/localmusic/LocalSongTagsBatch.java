package vangogh.localmusic;

import vangogh.storage.model.LocalSongTags;

import java.util.List;
import java.util.Objects;

/**
 * One page-to-Java tag write. The page sends every tag set read in the current
 * hydrate pass as a single command, because each {@code @KremaCommand} runs on
 * the UI thread: one batch is one SQLite transaction instead of one command per
 * track.
 */
public record LocalSongTagsBatch(List<LocalSongTags> tags) {

    public LocalSongTagsBatch {
        tags = tags == null
                ? List.of()
                : tags.stream().filter(Objects::nonNull).toList();
    }
}
