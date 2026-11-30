package vangogh.library;

import vangogh.storage.model.Collection;

import java.util.List;

/**
 * One read of the library: the queue plus the shelves that file it. The page
 * paints My Lists from {@code items} and Favorites from both, so a command
 * never has to combine two replies.
 */
public record LibrarySnapshot(List<LibraryItem> items, List<Collection> collections) {
}
