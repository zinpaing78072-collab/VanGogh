/* Van Gogh — My Searches prototype data.
 *
 * Cards mirror the shape the real rails paint (title, subtitle, year, meta,
 * rating, artwork) and every image is a local file, so "opens without network"
 * is literally true in this page.
 *
 * A saved search is the frozen set of shelves one query produced:
 *   { id, name, query, scope, savedAt, shelves: { movie: [card...], ... } }
 * `scope: "home"` means the query ran on Home (four shelves); `scope: "movie"`
 * means it ran from the Movies tab and only that shelf existed. Nothing here
 * fetches, and a reload restores the seeds.
 */
(function () {
  "use strict";

  function movie(id, title, sub, year, meta, rating) {
    return { id: id, title: title, sub: sub, year: year, meta: meta, rating: rating,
      img: "assets/movies/" + id + ".jpg" };
  }
  function music(id, title, sub, year, meta, rating) {
    return { id: id, title: title, sub: sub, year: year, meta: meta, rating: rating,
      img: "assets/music/" + id + ".jpg" };
  }
  function book(id, title, sub, year, meta, rating) {
    return { id: id, title: title, sub: sub, year: year, meta: meta, rating: rating,
      img: "assets/books/" + id + ".jpg" };
  }
  function game(id, title, sub, year, meta, rating) {
    return { id: id, title: title, sub: sub, year: year, meta: meta, rating: rating,
      img: "assets/games/" + id + ".jpg" };
  }

  var pools = {
    movie: [
      movie("godzilla_minus_zero", "Godzilla Minus Zero", "Takashi Yamazaki", 2026, "Sci-fi · 2h 05", 7.8),
      movie("the_odyssey", "The Odyssey", "Christopher Nolan", 2026, "Epic · 2h 40", 8.1),
      movie("inception", "Inception", "Christopher Nolan", 2010, "Thriller · 2h 28", 8.4),
      movie("interstellar", "Interstellar", "Christopher Nolan", 2014, "Sci-fi · 2h 49", 8.4),
      movie("spider_man_brand_new_day", "Spider-Man: Brand New Day", "Destin Daniel Cretton", 2026, "Action · 2h 10", 7.5),
      movie("hunger_games_sunrise", "The Hunger Games: Sunrise on the Reaping", "Francis Lawrence", 2026, "Dystopia · 2h 20", 7.2),
      movie("dark_knight", "The Dark Knight", "Christopher Nolan", 2008, "Crime · 2h 32", 9.0),
      movie("pulp_fiction", "Pulp Fiction", "Quentin Tarantino", 1994, "Crime · 2h 34", 8.9),
      movie("resident_evil", "Resident Evil", "Paul W. S. Anderson", 2002, "Horror · 1h 40", 6.7),
      movie("shawshank", "The Shawshank Redemption", "Frank Darabont", 1994, "Drama · 2h 22", 9.3),
      movie("forrest_gump", "Forrest Gump", "Robert Zemeckis", 1994, "Drama · 2h 22", 8.8),
      movie("godfather", "The Godfather", "Francis Ford Coppola", 1972, "Crime · 2h 55", 9.2)
    ],
    music: [
      music("dark-side", "The Dark Side of the Moon", "Pink Floyd", 1973, "Prog · 43 min", 9.4),
      music("kind-of-blue", "Kind of Blue", "Miles Davis", 1959, "Jazz · 45 min", 9.5),
      music("rumours", "Rumours", "Fleetwood Mac", 1977, "Rock · 40 min", 9.0),
      music("abbey-road", "Abbey Road", "The Beatles", 1969, "Rock · 47 min", 9.2),
      music("21", "21", "Adele", 2011, "Pop · 48 min", 8.1),
      music("thriller", "Thriller", "Michael Jackson", 1982, "Pop · 42 min", 8.9),
      music("born-to-run", "Born to Run", "Bruce Springsteen", 1975, "Rock · 43 min", 8.9)
    ],
    book: [
      book("piranesi", "Piranesi", "Susanna Clarke", 2020, "Fantasy · 245 pp", 8.4),
      book("station-eleven", "Station Eleven", "Emily St. John Mandel", 2014, "Sci-fi · 333 pp", 8.4),
      book("project-hail-mary", "Project Hail Mary", "Andy Weir", 2021, "Sci-fi · 476 pp", 8.6),
      book("beloved", "Beloved", "Toni Morrison", 1987, "Fiction · 324 pp", 8.8),
      book("kindred", "Kindred", "Octavia E. Butler", 1979, "Sci-fi · 287 pp", 8.6),
      book("left-hand-of-darkness", "The Left Hand of Darkness", "Ursula K. Le Guin", 1969, "Sci-fi · 300 pp", 8.5),
      book("remains-of-the-day", "The Remains of the Day", "Kazuo Ishiguro", 1989, "Fiction · 258 pp", 8.2),
      book("song-of-achilles", "The Song of Achilles", "Madeline Miller", 2011, "Myth · 352 pp", 8.7)
    ],
    game: [
      game("cyberpunk-2077", "Cyberpunk 2077", "CD Projekt Red", 2020, "RPG · PC / PS5", 8.1),
      game("alan-wake-2", "Alan Wake 2", "Remedy", 2023, "Horror · PC / PS5", 9.0),
      game("yakuza-0", "Yakuza 0", "Ryu ga Gotoku", 2015, "Action · PC / PS4", 8.7),
      game("subnautica", "Subnautica", "Unknown Worlds", 2018, "Survival · PC", 8.9),
      game("elden-ring", "Elden Ring", "FromSoftware", 2022, "Action RPG · PC / PS5", 9.6),
      game("god-of-war-ragnarok", "God of War Ragnarök", "Santa Monica", 2022, "Action · PS5", 9.4),
      game("forza-horizon-6", "Forza Horizon 6", "Playground", 2026, "Racing · PC / XSX", 8.8),
      game("007-first-light", "007 First Light", "IO Interactive", 2026, "Action · PS5 / XSX", 8.3)
    ]
  };

  var byId = {};
  Object.keys(pools).forEach(function (form) {
    pools[form].forEach(function (card) { byId[form + ":" + card.id] = card; });
  });

  /* Build a shelf from ids, keeping the stored cards as plain data — the same
   * thing the real save would serialize. */
  function shelf(form, ids) {
    return ids.map(function (id) {
      var card = byId[form + ":" + id];
      return Object.assign({}, card, { form: form });
    });
  }

  var live = {
    kind: "trending",
    query: "",
    scope: "home",
    builtAt: "2026-12-08T18:40:00",
    shelves: {
      movie: shelf("movie", ["godzilla_minus_zero", "the_odyssey", "inception",
        "spider_man_brand_new_day", "interstellar"]),
      music: shelf("music", ["dark-side", "kind-of-blue", "rumours", "21"]),
      book: shelf("book", ["piranesi", "station-eleven", "project-hail-mary", "beloved"]),
      game: shelf("game", ["cyberpunk-2077", "alan-wake-2", "yakuza-0", "subnautica"])
    }
  };

  var saved = [
    {
      id: "s1",
      name: "tokyo, after rain",
      query: "rainy night in tokyo",
      scope: "home",
      savedAt: "2026-12-05T21:12:00",
      shelves: {
        movie: shelf("movie", ["godzilla_minus_zero", "interstellar", "inception", "the_odyssey"]),
        music: shelf("music", ["kind-of-blue", "dark-side", "rumours"]),
        book: shelf("book", ["piranesi", "station-eleven", "remains-of-the-day"]),
        game: shelf("game", ["yakuza-0", "cyberpunk-2077", "subnautica"])
      }
    },
    {
      id: "s2",
      name: "quiet space",
      query: "quiet science fiction",
      scope: "home",
      savedAt: "2026-11-30T09:05:00",
      shelves: {
        movie: shelf("movie", ["interstellar", "the_odyssey"]),
        music: shelf("music", ["dark-side", "kind-of-blue"]),
        book: shelf("book", ["project-hail-mary", "left-hand-of-darkness", "station-eleven"]),
        game: shelf("game", ["subnautica", "elden-ring"])
      }
    },
    {
      id: "s3",
      name: "blade runner blues",
      query: "neon noir",
      scope: "movie",
      savedAt: "2026-11-24T22:48:00",
      shelves: {
        movie: shelf("movie", ["dark_knight", "resident_evil", "pulp_fiction", "inception"])
      }
    },
    {
      id: "s4",
      name: "comfort rewatch",
      query: "1980s crowd pleasers",
      scope: "home",
      savedAt: "2026-11-18T19:30:00",
      shelves: {
        movie: shelf("movie", ["forrest_gump", "shawshank", "godfather"]),
        music: shelf("music", ["thriller", "born-to-run"]),
        book: shelf("book", ["beloved", "song-of-achilles"]),
        game: shelf("game", ["god-of-war-ragnarok", "forza-horizon-6"])
      }
    }
  ];

  /* Deterministic "fresh run" for the Update results demo: keep the shape,
   * swap in cards the previous run did not show. */
  function rerun(form, previousIds, count) {
    var seen = previousIds || [];
    var pool = pools[form];
    var fresh = [];
    var i;
    for (i = 0; i < pool.length && fresh.length < count; i++) {
      if (seen.indexOf(pool[i].id) === -1) fresh.push(pool[i].id);
    }
    for (i = 0; i < pool.length && fresh.length < count; i++) {
      if (fresh.indexOf(pool[i].id) === -1) fresh.push(pool[i].id);
    }
    return shelf(form, fresh);
  }

  window.VG_DATA = {
    today: "2026-12-08",
    forms: ["movie", "music", "book", "game"],
    labels: { movie: "Movies", music: "Music", book: "Books", game: "Games" },
    units: { movie: "films", music: "songs", book: "books", game: "games" },
    live: live,
    saved: saved,
    shelf: shelf,
    rerun: rerun
  };
})();
