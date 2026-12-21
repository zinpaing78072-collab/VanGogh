package vangogh.storage;

import io.vavr.collection.List;
import io.vavr.control.Either;
import io.vavr.control.Option;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import vangogh.error.FetchError;
import vangogh.storage.model.LocalBook;
import vangogh.storage.model.LocalBookDraft;

import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

/**
 * {@code local_book} is normalized: repeated authors live once per user in
 * {@code local_author}, repeated folders share {@code local_folder}, and each
 * book references them by foreign key.
 */
class LocalBookRepositoryTest {

    @TempDir
    Path temp;

    private Database database;
    private LocalBookRepository books;
    private long userId;

    @BeforeEach
    void setUp() {
        database = Database.open(temp.resolve("books.db"));
        books = new LocalBookRepository(database);
        userId = new UserRepository(database).local().get().id();
    }

    @AfterEach
    void tearDown() {
        database.close();
    }

    @Test
    void booksWithTheSameAuthorAndFolderShareLookupRows() {
        add(draft("file:/books/one.pdf", "One", "Jane Austen"), "/books",
                "/books/one.pdf", 10);
        add(draft("file:/books/two.pdf", "Two", "Jane Austen"), "/books",
                "/books/two.pdf", 20);

        assertEquals(2, count("local_book"), "the files stay two rows");
        assertEquals(1, count("local_author"), "one author row, shared by both books");
        assertEquals(1, count("local_folder"), "one folder row, shared by both books");

        LocalBook one = find("file:/books/one.pdf");
        assertEquals("Jane Austen", one.author());
        assertEquals("/books", one.folder());
        assertEquals("/books/one.pdf", one.file());
        assertEquals(10L, one.addedAt());
        LocalBook two = find("file:/books/two.pdf");
        assertEquals("Jane Austen", two.author());
        assertEquals("/books", two.folder());
        assertEquals("/books/two.pdf", two.file());
    }

    @Test
    void distinctAuthorsAndFoldersGetSeparateRowsAndEmptyAuthorHasNoLookup() {
        add(draft("openlibrary:OL1W", "One", "Author A"), "/books/a", null, 10);
        add(draft("openlibrary:OL2W", "Two", "Author B"), "/books/b", null, 20);
        add(draft("openlibrary:OL3W", "Three", ""), null, null, 30);

        assertEquals(3, count("local_book"));
        assertEquals(2, count("local_author"));
        assertEquals(2, count("local_folder"));

        LocalBook third = find("openlibrary:OL3W");
        assertEquals("", third.author(), "an empty author stays the empty-string shape");
        assertNull(third.folder());
        assertNull(third.file());
    }

    @Test
    void linkReusesFolderRowsAndSetFileKeepsTheBook() {
        add(draft("openlibrary:OL1W", "One", "Author A"), null, null, 10);
        add(draft("openlibrary:OL2W", "Two", "Author A"), null, null, 20);
        assertEquals(0, count("local_folder"));
        assertEquals(1, count("local_author"));

        assertRight(books.link(userId, "openlibrary:OL1W", "/books/a", "/books/a/one.pdf"));
        assertRight(books.link(userId, "openlibrary:OL2W", "/books/a", "/books/a/two.pdf"));

        assertEquals(1, count("local_folder"), "both rows reuse the same folder lookup");
        assertEquals(1, count("local_author"), "both rows reuse the same author lookup");
        LocalBook one = find("openlibrary:OL1W");
        assertEquals("/books/a", one.folder());
        assertEquals("/books/a/one.pdf", one.file());

        assertRight(books.setFile(userId, "openlibrary:OL1W", "/books/a/other.pdf"));
        LocalBook updated = find("openlibrary:OL1W");
        assertEquals("/books/a", updated.folder(), "setFile only moves the open PDF");
        assertEquals("/books/a/other.pdf", updated.file());
        assertEquals("Author A", updated.author());

        Option<LocalBook> byFile = byFile("/books/a/other.pdf");
        assertTrue(byFile.isDefined());
        assertEquals("openlibrary:OL1W", byFile.get().key());
        assertEquals("Author A", byFile.get().author());
        assertEquals("/books/a", byFile.get().folder());
    }

    @Test
    void linkWithoutAFolderClearsTheFolderReference() {
        add(draft("openlibrary:OL1W", "One", "Author A"), "/books/a", "/books/a/one.pdf", 10);
        assertEquals(1, count("local_folder"));

        assertRight(books.link(userId, "openlibrary:OL1W", null, "/other/one.pdf"));

        LocalBook row = find("openlibrary:OL1W");
        assertNull(row.folder());
        assertEquals("/other/one.pdf", row.file());
        assertEquals("/other/one.pdf", byFile("/other/one.pdf").get().file());
    }

    @Test
    void progressWritesKeepTheJoinedAuthorAndFolder() {
        add(draft("file:/books/one.pdf", "One", "Jane Austen"), "/books",
                "/books/one.pdf", 10);

        assertRight(books.saveProgress(userId, "file:/books/one.pdf", 7, 20, 99));

        LocalBook row = find("file:/books/one.pdf");
        assertEquals("Jane Austen", row.author());
        assertEquals("/books", row.folder());
        assertEquals(99L, row.lastReadAt());
        assertEquals(7, row.lastPage());
        assertEquals(20, row.pageCount());
        assertEquals(0.35, row.progress(), 0.0001);
    }

    @Test
    void legacyTextColumnsAreGoneFromLocalBook() {
        java.util.List<String> columns = database.read(context -> context
                .fetch("pragma table_info(local_book)")
                .getValues("name", String.class));

        assertFalse(columns.contains("author"));
        assertFalse(columns.contains("folder"));
        assertTrue(columns.containsAll(java.util.List.of(
                "title", "author_id", "folder_id", "file", "year", "cover_url",
                "added_at", "last_read_at", "last_page", "page_count", "progress")));
    }

    private static LocalBookDraft draft(String key, String title, String author) {
        return new LocalBookDraft(key, title, author, 0, "");
    }

    private void add(LocalBookDraft draft, String folder, String file, long now) {
        assertRight(books.add(userId, draft, folder, file, now));
    }

    private LocalBook find(String key) {
        Either<FetchError, Option<LocalBook>> found = books.find(userId, key);
        assertTrue(found.isRight(), () -> "find failed: " + found);
        return found.get().getOrElseThrow(() -> new AssertionError("missing book " + key));
    }

    private Option<LocalBook> byFile(String file) {
        Either<FetchError, Option<LocalBook>> found = books.byFile(userId, file);
        assertTrue(found.isRight(), () -> "byFile failed: " + found);
        return found.get();
    }

    private static void assertRight(Either<?, Integer> result) {
        assertTrue(result.isRight(), () -> "write failed: " + result);
        assertEquals(1, result.get(), "one row changed");
    }

    private int count(String table) {
        return database.read(context -> context
                .fetchOne("select count(*) from " + table)
                .get(0, Integer.class));
    }
}
