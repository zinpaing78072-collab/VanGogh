package vangogh.storage.model;

import java.util.List;

/**
 * One named shelf over a user's favorites. {@code accent} is a theme role name
 * ({@code pink}, {@code violet}, {@code cyan}, {@code lime}), never a colour
 * value: the active theme decides what each name paints.
 *
 * <p>{@code memberIds} are {@code saved} row ids, gathered by the repository's
 * join read so the page never has to walk the join table itself.
 */
public record Collection(
        long id,
        long userId,
        String name,
        String accent,
        String blurb,
        long position,
        long createdAt,
        List<Long> memberIds
) {
}
