package vangogh.localbooks;

/**
 * One PDF a My Books row can read, as the page's picker shows it.
 *
 * <p>A folder row lists every PDF found inside the folder; the selected one is
 * the PDF the reader opens. A single-file row lists exactly that file. The
 * {@code relative} label is what the dropdown paints, so two files with the
 * same name in different subfolders stay distinguishable.
 */
public record LocalBookFile(
        String path,
        String name,
        String relative,
        boolean custom,
        boolean selected,
        boolean recommended) {}
