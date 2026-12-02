/* Home prototype — the sample sets.
 *
 * Two cached AI sets, shaped like the file the real slice would store in
 * `~/.van-gogh/home.json`: one seed list plus one row array per form. Card
 * fields match what the real cards already render (title, year, genre/author,
 * rating, artwork); `why` is the prototype's addition — the one-line reason a
 * recommendation row could show when there is room for it.
 *
 * Artwork is the app's own poster set, copied from the Favorites prototype so
 * this folder stands alone. Every title below is a real card from that set.
 */
(function () {
  "use strict";

  /* ---------------------------------------------------------------- seeds */

  var SEEDS_A = [
    { form: "movie", title: "Inception", sub: "Christopher Nolan", img: "assets/movies/inception.jpg" },
    { form: "music", title: "Rumours", sub: "Fleetwood Mac", img: "assets/music/rumours.jpg" },
    { form: "book", title: "Piranesi", sub: "Susanna Clarke", img: "assets/books/piranesi.jpg" }
  ];

  var SEEDS_B = [
    { form: "movie", title: "The Dark Knight", sub: "Christopher Nolan", img: "assets/movies/dark_knight.jpg" },
    { form: "music", title: "Abbey Road", sub: "The Beatles", img: "assets/music/abbey-road.jpg" },
    { form: "book", title: "Project Hail Mary", sub: "Andy Weir", img: "assets/books/project-hail-mary.jpg" }
  ];

  /* -------------------------------------------------------------- shelves */

  var MOVIES = [
    {
      id: "m-interstellar", title: "Interstellar", sub: "Christopher Nolan", year: 2014,
      meta: "Sci-Fi", rating: 8.4, img: "assets/movies/interstellar.jpg",
      why: "Same appetite for one big idea under a very big sky."
    },
    {
      id: "m-dark-knight", title: "The Dark Knight", sub: "Christopher Nolan", year: 2008,
      meta: "Crime", rating: 9.0, img: "assets/movies/dark_knight.jpg",
      why: "The colder Nolan: plans inside plans, no clean exit."
    },
    {
      id: "m-odyssey", title: "The Odyssey", sub: "Christopher Nolan", year: 2026,
      meta: "Adventure", rating: null, img: "assets/movies/the_odyssey.jpg",
      why: "The scale those dreams were reaching for."
    },
    {
      id: "m-godzilla", title: "Godzilla Minus One", sub: "Takashi Yamazaki", year: 2023,
      meta: "Sci-Fi", rating: 7.7, img: "assets/movies/godzilla_minus_zero.jpg",
      why: "Monster scale with a human spine, like the best Nolan."
    },
    {
      id: "m-pulp-fiction", title: "Pulp Fiction", sub: "Quentin Tarantino", year: 1994,
      meta: "Crime", rating: 8.9, img: "assets/movies/pulp_fiction.jpg",
      why: "Structure games worth rewatching for the joins."
    },
    {
      id: "m-spider-man", title: "Spider-Man: Brand New Day", sub: "Destin Daniel Cretton", year: 2026,
      meta: "Action", rating: null, img: "assets/movies/spider_man_brand_new_day.jpg",
      why: "A lighter palate cleanser between the heavy ones."
    },
    {
      id: "m-godfather", title: "The Godfather", sub: "Francis Ford Coppola", year: 1972,
      meta: "Crime", rating: 9.2, img: "assets/movies/godfather.jpg",
      why: "The patient kind of crime film you keep circling."
    },
    {
      id: "m-shawshank", title: "The Shawshank Redemption", sub: "Frank Darabont", year: 1994,
      meta: "Drama", rating: 9.3, img: "assets/movies/shawshank.jpg",
      why: "A long quiet build with one enormous payoff."
    }
  ];

  var MUSIC = [
    {
      id: "s-21", title: "21", sub: "Adele", year: 2011,
      meta: "Album · Pop", rating: null, img: "assets/music/21.jpg",
      why: "Big voice, small rooms — the Rumours trick."
    },
    {
      id: "s-abbey-road", title: "Abbey Road", sub: "The Beatles", year: 1969,
      meta: "Album · Rock", rating: null, img: "assets/music/abbey-road.jpg",
      why: "Side-two suites for the mood you keep replaying."
    },
    {
      id: "s-born-to-run", title: "Born to Run", sub: "Bruce Springsteen", year: 1975,
      meta: "Album · Rock", rating: null, img: "assets/music/born-to-run.jpg",
      why: "Widescreen romantic rock with the same lift."
    },
    {
      id: "s-dark-side", title: "The Dark Side of the Moon", sub: "Pink Floyd", year: 1973,
      meta: "Album · Progressive Rock", rating: null, img: "assets/music/dark-side.jpg",
      why: "Headphones on, start to finish."
    },
    {
      id: "s-kind-of-blue", title: "Kind of Blue", sub: "Miles Davis", year: 1959,
      meta: "Album · Jazz", rating: null, img: "assets/music/kind-of-blue.jpg",
      why: "Space between the notes, like a good band's ego."
    },
    {
      id: "s-thriller", title: "Thriller", sub: "Michael Jackson", year: 1982,
      meta: "Album · Pop", rating: null, img: "assets/music/thriller.jpg",
      why: "A hook every ninety seconds, no filler side."
    }
  ];

  var BOOKS = [
    {
      id: "b-hail-mary", title: "Project Hail Mary", sub: "Andy Weir", year: 2021,
      meta: "Science Fiction", pages: 476, rating: 8.7,
      img: "assets/books/project-hail-mary.jpg",
      why: "Problem-solving with a warm centre, like Piranesi's puzzle."
    },
    {
      id: "b-station-eleven", title: "Station Eleven", sub: "Emily St. John Mandel", year: 2014,
      meta: "Literary Fiction", pages: 333, rating: 8.3,
      img: "assets/books/station-eleven.jpg",
      why: "A quiet apocalypse that still believes in art."
    },
    {
      id: "b-left-hand", title: "The Left Hand of Darkness", sub: "Ursula K. Le Guin", year: 1969,
      meta: "Science Fiction", pages: 304, rating: 8.4,
      img: "assets/books/left-hand-of-darkness.jpg",
      why: "A cold world and an intimate politics."
    },
    {
      id: "b-beloved", title: "Beloved", sub: "Toni Morrison", year: 1987,
      meta: "Literary Fiction", pages: 324, rating: 8.5,
      img: "assets/books/beloved.jpg",
      why: "A house that remembers everything Piranesi's halls hold."
    },
    {
      id: "b-kindred", title: "Kindred", sub: "Octavia E. Butler", year: 1979,
      meta: "Science Fiction", pages: 287, rating: 8.5,
      img: "assets/books/kindred.jpg",
      why: "Time travel used as a moral trap, not a toy."
    },
    {
      id: "b-remains", title: "The Remains of the Day", sub: "Kazuo Ishiguro", year: 1989,
      meta: "Literary Fiction", pages: 258, rating: 8.6,
      img: "assets/books/remains-of-the-day.jpg",
      why: "Restraint doing all of the emotional work."
    },
    {
      id: "b-achilles", title: "The Song of Achilles", sub: "Madeline Miller", year: 2011,
      meta: "Myth", pages: 352, rating: 8.8,
      img: "assets/books/song-of-achilles.jpg",
      why: "Myth retold at human scale."
    }
  ];

  var GAMES = [
    {
      id: "g-cyberpunk", title: "Cyberpunk 2077", sub: "CD Projekt Red", year: 2020,
      meta: "RPG", age: "M", img: "assets/games/cyberpunk-2077.jpg",
      why: "A dense city full of loud, expensive choices."
    },
    {
      id: "g-alan-wake-2", title: "Alan Wake 2", sub: "Remedy Entertainment", year: 2023,
      meta: "Survival Horror", age: "M", img: "assets/games/alan-wake-2.jpg",
      why: "Story first, flashlight second."
    },
    {
      id: "g-elden-ring", title: "Elden Ring", sub: "FromSoftware", year: 2022,
      meta: "Action RPG", age: "M", img: "assets/games/elden-ring.jpg",
      why: "No map markers, all pull — the opposite of a checklist."
    },
    {
      id: "g-ragnarok", title: "God of War Ragnarök", sub: "Santa Monica Studio", year: 2022,
      meta: "Action Adventure", age: "M", img: "assets/games/god-of-war-ragnarok.jpg",
      why: "Myth at arm's length, family at the centre."
    },
    {
      id: "g-subnautica", title: "Subnautica", sub: "Unknown Worlds", year: 2018,
      meta: "Survival", age: "E10+", img: "assets/games/subnautica.jpg",
      why: "Fear of the water, handled gently."
    },
    {
      id: "g-yakuza-0", title: "Yakuza 0", sub: "Ryu Ga Gotoku Studio", year: 2015,
      meta: "Action Adventure", age: "M", img: "assets/games/yakuza-0.jpg",
      why: "A crime epic with karaoke between the knife fights."
    },
    {
      id: "g-forza", title: "Forza Horizon 6", sub: "Playground Games", year: 2026,
      meta: "Racing", age: "E", img: "assets/games/forza-horizon-6.jpg",
      why: "Pure motion, no stakes — the good kind of empty."
    },
    {
      id: "g-007", title: "007 First Light", sub: "IO Interactive", year: 2026,
      meta: "Stealth", age: "T", img: "assets/games/007-first-light.jpg",
      why: "A spy fantasy with rooms to sneak through."
    }
  ];

  /* Search demo — one query, four different answers, because the four
   * networks fail and succeed independently. Used by ?state=search and by
   * the row-state chips in the prototype bar. */
  var SEARCH_ROWS = {
    query: "cyberpunk",
    movie: { status: "ready", items: [MOVIES[1], MOVIES[5]] },
    music: { status: "empty", items: [] },
    book: { status: "error", items: [], error: "Open Library didn't answer." },
    game: {
      status: "ready",
      items: [
        { id: "g-cyberpunk", title: "Cyberpunk 2077", sub: "CD Projekt Red", year: 2020, meta: "RPG", age: "M", why: "The obvious answer, and still the right one.", img: "assets/games/cyberpunk-2077.jpg" },
        { id: "g-alan-wake-2", title: "Alan Wake 2", sub: "Remedy Entertainment", year: 2023, meta: "Survival Horror", age: "M", why: "Neon dread without the open-world homework.", img: "assets/games/alan-wake-2.jpg" },
        { id: "g-yakuza-0", title: "Yakuza 0", sub: "Ryu Ga Gotoku Studio", year: 2015, meta: "Action Adventure", age: "M", why: "A city at night with a hundred side doors.", img: "assets/games/yakuza-0.jpg" }
      ]
    }
  };

  window.HOME_SETS = [
    {
      builtAt: "2026-12-01T07:40:00",
      seeds: SEEDS_A,
      rows: { movie: MOVIES, music: MUSIC, book: BOOKS, game: GAMES }
    },
    {
      builtAt: "2026-12-01T09:12:00",
      seeds: SEEDS_B,
      rows: {
        movie: [MOVIES[4], MOVIES[6], MOVIES[1], MOVIES[0], MOVIES[3], MOVIES[7], MOVIES[2], MOVIES[5]],
        music: [MUSIC[0], MUSIC[4], MUSIC[3], MUSIC[1], MUSIC[2], MUSIC[5]],
        book: [BOOKS[0], BOOKS[5], BOOKS[4], BOOKS[6], BOOKS[1], BOOKS[2], BOOKS[3]],
        game: [GAMES[3], GAMES[1], GAMES[2], GAMES[6], GAMES[4], GAMES[5], GAMES[7], GAMES[0]]
      }
    }
  ];

  window.HOME_SEARCH = SEARCH_ROWS;
})();
