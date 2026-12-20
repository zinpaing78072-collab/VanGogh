/**
 * Profile universe descriptors — the stable order, labels and icons of the
 * headline numbers. The numbers and collection tiles are read from live
 * `library` state in ProfileView; nothing here holds fixture data.
 */

export type ProfileIcon =
  | "bookmark"
  | "heart"
  | "playlist"
  | "activity"
  | "film"
  | "music"
  | "tv"
  | "book"
  | "plus";

export type ProfileStatKey = "saved" | "favorites" | "collections";

export interface ProfileStat {
  key: ProfileStatKey;
  label: string;
  icon: ProfileIcon;
}

export const PROFILE_STATS: ProfileStat[] = [
  { key: "saved", label: "Saved", icon: "bookmark" },
  { key: "favorites", label: "Favorites", icon: "heart" },
  { key: "collections", label: "Collections", icon: "playlist" },
];
