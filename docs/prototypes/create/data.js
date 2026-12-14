/* Create prototype — sample library, projects and concepts.
 *
 * Everything here is fixture data for the review artifact. The records mirror
 * the shapes the spec proposes: a saved work becomes a seed, a project is a
 * folder of concept files, and every concept carries the template's fields
 * plus prose of roughly 250-350 words.
 *
 * Concepts are standalone. No concept in this file reads another, shares a
 * setting with one, or belongs to a project canon. The only continuity the
 * product allows is "use as a seed".
 *
 * Artwork is referenced from the shared copies beside the Favorites prototype
 * (`../favorites/assets/...`), so this page adds no binaries of its own.
 */
window.CREATE_DATA = {
  storageRoot: "~/Documents/VanGogh",

  kinds: {
    world: { label: "World", plural: "Worlds", folder: "worlds", icon: "globe", order: 0 },
    faction: { label: "Faction", plural: "Factions", folder: "factions", icon: "users", order: 1 },
    character: { label: "Character", plural: "Characters", folder: "characters", icon: "user", order: 2 },
    storyline: { label: "Storyline", plural: "Storylines", folder: "storylines", icon: "route", order: 3 },
    conflict: { label: "Conflict", plural: "Conflicts", folder: "conflicts", icon: "bolt", order: 4 }
  },

  kindOrder: ["world", "faction", "character", "storyline", "conflict"],

  templates: [
    {
      id: "character",
      name: "Character",
      blurb: "A person with a want, a need and a wound.",
      fields: ["Role", "Want", "Need", "Wound", "Voice"]
    },
    {
      id: "world",
      name: "World",
      blurb: "A place with rules, a tension and a key location.",
      fields: ["Rule one", "Rule two", "Rule three", "Tension", "Key place"]
    },
    {
      id: "storyline",
      name: "Storyline",
      blurb: "A premise, five beats and a turn that costs something.",
      fields: ["Premise", "Beat 1", "Beat 2", "Beat 3", "Beat 4", "Beat 5", "Turn"]
    },
    {
      id: "faction",
      name: "Faction",
      blurb: "A group seen from outside, then from inside.",
      fields: ["Creed", "Method", "Leverage", "Weakness"]
    },
    {
      id: "conflict",
      name: "Conflict",
      blurb: "Two sides, high stakes and a flashpoint.",
      fields: ["Sides", "Stakes", "Flashpoint"]
    }
  ],

  /* ------------------------------------------------------------- saved works */

  seeds: [
    {
      id: "m-inception", domain: "movie", title: "Inception", sub: "Christopher Nolan",
      year: 2010, meta: "Sci-Fi · Thriller", img: "../favorites/assets/movies/inception.jpg",
      overview: "A thief who steals dreams is hired to plant one, and the job follows him home."
    },
    {
      id: "m-interstellar", domain: "movie", title: "Interstellar", sub: "Christopher Nolan",
      year: 2014, meta: "Sci-Fi · Drama", img: "../favorites/assets/movies/interstellar.jpg",
      overview: "A farmer and a small crew cross a dying solar system looking for somewhere to live."
    },
    {
      id: "m-dark-knight", domain: "movie", title: "The Dark Knight", sub: "Christopher Nolan",
      year: 2008, meta: "Crime · Action", img: "../favorites/assets/movies/dark_knight.jpg",
      overview: "A city's masked protector is pushed toward the line he swore he would not cross."
    },
    {
      id: "m-pulp-fiction", domain: "movie", title: "Pulp Fiction", sub: "Quentin Tarantino",
      year: 1994, meta: "Crime · Drama", img: "../favorites/assets/movies/pulp_fiction.jpg",
      overview: "Two hitmen, a boxer and a gangster's wife collide across one Los Angeles day."
    },
    {
      id: "m-godfather", domain: "movie", title: "The Godfather", sub: "Francis Ford Coppola",
      year: 1972, meta: "Crime · Drama", img: "../favorites/assets/movies/godfather.jpg",
      overview: "A reluctant son inherits a criminal empire and discovers what keeping it costs."
    },
    {
      id: "m-godzilla", domain: "movie", title: "Godzilla Minus One", sub: "Takashi Yamazaki",
      year: 2023, meta: "Sci-Fi · Action", img: "../favorites/assets/movies/godzilla_minus_zero.jpg",
      overview: "A failed pilot faces a monster in a country that is already in ruins."
    },
    {
      id: "m-shawshank", domain: "movie", title: "The Shawshank Redemption", sub: "Frank Darabont",
      year: 1994, meta: "Drama", img: "../favorites/assets/movies/shawshank.jpg",
      overview: "A banker sentenced for murder builds a quiet life, and a way out, inside prison."
    },
    {
      id: "m-sunrise", domain: "movie", title: "Sunrise on the Reaping", sub: "Francis Lawrence",
      year: 2026, meta: "Sci-Fi · Adventure", img: "../favorites/assets/movies/hunger_games_sunrise.jpg",
      overview: "A young tribute is sent into a games that will not let her family forget."
    },

    {
      id: "s-kind-of-blue", domain: "music", title: "Kind of Blue", sub: "Miles Davis",
      year: 1959, meta: "Jazz", img: "../favorites/assets/music/kind-of-blue.jpg", square: true
    },
    {
      id: "s-dark-side", domain: "music", title: "The Dark Side of the Moon", sub: "Pink Floyd",
      year: 1973, meta: "Progressive Rock", img: "../favorites/assets/music/dark-side.jpg", square: true
    },
    {
      id: "s-rumours", domain: "music", title: "Rumours", sub: "Fleetwood Mac",
      year: 1977, meta: "Rock", img: "../favorites/assets/music/rumours.jpg", square: true
    },
    {
      id: "s-21", domain: "music", title: "21", sub: "Adele",
      year: 2011, meta: "Pop · Soul", img: "../favorites/assets/music/21.jpg", square: true
    },

    {
      id: "b-piranesi", domain: "book", title: "Piranesi", sub: "Susanna Clarke",
      year: 2020, meta: "Susanna Clarke · 245 pages", img: "../favorites/assets/books/piranesi.jpg",
      overview: "A man maps an infinite house and the tides that govern it."
    },
    {
      id: "b-left-hand", domain: "book", title: "The Left Hand of Darkness", sub: "Ursula K. Le Guin",
      year: 1969, meta: "Ursula K. Le Guin · 304 pages",
      img: "../favorites/assets/books/left-hand-of-darkness.jpg",
      overview: "An envoy visits a world without fixed gender and learns what his own costs."
    },
    {
      id: "b-beloved", domain: "book", title: "Beloved", sub: "Toni Morrison",
      year: 1987, meta: "Toni Morrison · 324 pages", img: "../favorites/assets/books/beloved.jpg",
      overview: "A woman rebuilds her life after slavery, and the daughter she lost returns."
    },
    {
      id: "b-remains", domain: "book", title: "The Remains of the Day", sub: "Kazuo Ishiguro",
      year: 1989, meta: "Kazuo Ishiguro · 258 pages",
      img: "../favorites/assets/books/remains-of-the-day.jpg",
      overview: "An English butler looks back on a life spent in service, and what it missed."
    },
    {
      id: "b-station-eleven", domain: "book", title: "Station Eleven", sub: "Emily St. John Mandel",
      year: 2014, meta: "Emily St. John Mandel · 333 pages",
      img: "../favorites/assets/books/station-eleven.jpg",
      overview: "A travelling theatre troupe survives a pandemic by performing."
    },
    {
      id: "b-hail-mary", domain: "book", title: "Project Hail Mary", sub: "Andy Weir",
      year: 2021, meta: "Andy Weir · 476 pages", img: "../favorites/assets/books/project-hail-mary.jpg",
      overview: "A lone astronaut wakes with amnesia and one impossible job."
    },

    {
      id: "g-alan-wake", domain: "game", title: "Alan Wake 2", sub: "Remedy Entertainment",
      year: 2023, meta: "Survival Horror", img: "../favorites/assets/games/alan-wake-2.jpg",
      overview: "A writer and an FBI agent descend into a story that keeps rewriting them."
    },
    {
      id: "g-cyberpunk", domain: "game", title: "Cyberpunk 2077", sub: "CD Projekt Red",
      year: 2020, meta: "RPG", img: "../favorites/assets/games/cyberpunk-2077.jpg",
      overview: "A mercenary in a city of chrome chases a score that could buy immortality."
    },
    {
      id: "g-elden-ring", domain: "game", title: "Elden Ring", sub: "FromSoftware",
      year: 2022, meta: "Action RPG", img: "../favorites/assets/games/elden-ring.jpg",
      overview: "A tarnished exile seeks the shards of a broken ring and the throne they promise."
    },
    {
      id: "g-subnautica", domain: "game", title: "Subnautica", sub: "Unknown Worlds",
      year: 2018, meta: "Survival", img: "../favorites/assets/games/subnautica.jpg",
      overview: "A crash survivor builds a life on an ocean planet and dives too deep."
    },
    {
      id: "g-yakuza", domain: "game", title: "Yakuza 0", sub: "Ryu Ga Gotoku Studio",
      year: 2015, meta: "Action Adventure", img: "../favorites/assets/games/yakuza-0.jpg",
      overview: "Two men on opposite sides of a real-estate war in 1988 Japan."
    }
  ],

  /* ------------------------------------------------------------ collections */

  collections: [
    {
      id: "anthropocene",
      title: "The Anthropocene Shelf",
      blurb: "Nine works about systems bigger than the people inside them — ledgers, rivers, weather, and the ones who keep the records.",
      updated: "2026-12-09T22:40",
      items: [
        "m-inception", "m-interstellar", "m-godzilla",
        "b-left-hand", "b-piranesi", "b-station-eleven", "b-remains",
        "g-subnautica", "s-kind-of-blue"
      ]
    }
  ],

  /* --------------------------------------------------------------- projects */

  projects: [
    {
      id: "field-notes",
      name: "Field Notes",
      modified: "2026-12-10T18:42",
      concepts: [
        {
          id: "the-weather-archive",
          kind: "world",
          title: "The Weather Archive",
          created: "2026-12-10T18:40",
          seeds: ["Piranesi", "The Left Hand of Darkness", "Kind of Blue"],
          angle: "A coast that has forgotten what rain sounds like",
          fields: [
            { label: "Rule one", value: "Every storm is bottled, labelled and shelved before it reaches the coast." },
            { label: "Rule two", value: "A bottle may be opened only by the archivist who sealed it." },
            { label: "Rule three", value: "No weather may be destroyed, only reclassified." },
            { label: "Tension", value: "The archive is full, and the coast has begun to receive storms nobody bottled." },
            { label: "Key place", value: "The Cold Room, a vault where the oldest winters are kept at the temperature they were caught." }
          ],
          prose: [
            "The Weather Archive occupies a hill above a coast that has not seen rain in forty years. Its shelves hold glass jars of every size, each one labelled with a date, a pressure and the name of the storm inside. The city below is dry and orderly because the weather is kept up here, sorted into decades, and released in amounts the Committee can explain to a farmer with a straight face.",
            "Edda Marr has worked the Cold Room since she was nineteen. She can tell a hurricane from the weight of its jar and a drought from the way the glass fogs at dawn. Her job is not to predict the sky but to decide which old storm is owed to which dry field, and in thirty years she has never once opened a jar she did not seal herself.",
            "Then jars begin to arrive on the loading dock that nobody bottled. They are warm, unlabelled, and full of a rain that smells like the coast before the archive existed. Edda logs them as pending, the way she was taught, and tries not to notice that the shelves behind her are emptying themselves. By the end of the week, the oldest winter is missing."
          ]
        },
        {
          id: "the-salt-cartographers",
          kind: "faction",
          title: "The Salt Cartographers",
          created: "2026-12-09T20:25",
          seeds: ["The Remains of the Day", "The Godfather"],
          angle: "",
          fields: [
            { label: "Creed", value: "A coast is a claim, and a claim must be tasted." },
            { label: "Method", value: "They walk the shoreline at low tide, mapping shoals by the salt left on their tongues." },
            { label: "Leverage", value: "Their maps are the only ones that agree with the sea." },
            { label: "Weakness", value: "No two cartographers have ever produced the same map twice." }
          ],
          prose: [
            "The Salt Cartographers have no building and no seal. They meet at low tide on the north beach, where the mud is firm enough to hold a table, and they argue about the shape of the coast while the water waits behind them. Every map they make is drawn from taste: the salt left on a tongue after a wave retreats, the mineral ghost of a shoal that will not show on any sounding line.",
            "A cartographer begins as a taster, walking the same mile of shore for a year until they can name a creek blindfolded. Only then are they allowed to draw. The guild's rule is simple and absolute: a map may not be corrected, only replaced. The old one is burned at the next low tide, and everyone pretends not to remember it.",
            "The trouble starts when the sea begins to taste different. A young cartographer maps a channel where no channel has ever been, and an old one insists the shoreline has not moved. Both maps are burned. Both are redrawn. The guild meets again at dawn, and for the first time in its history nobody brings a table. That is the first thing the young cartographer notices."
          ]
        },
        {
          id: "ilsa-fenn",
          kind: "character",
          title: "Ilsa Fenn, the Last Lamplighter",
          created: "2026-12-10T17:15",
          seeds: ["Beloved", "Kind of Blue"],
          angle: "Let her jokes land badly",
          fields: [
            { label: "Role", value: "The only person still licensed to light the harbour lamps by hand." },
            { label: "Want", value: "To keep the lamps burning until the city remembers why they matter." },
            { label: "Need", value: "To let someone else carry the flame before she burns out." },
            { label: "Wound", value: "Her brother drowned on the night the lamps were automated." },
            { label: "Voice", value: "Brisk, superstitious, tells jokes that arrive too late." }
          ],
          prose: [
            "Ilsa Fenn lights forty-one lamps a night and has done so for twenty-six years. The city replaced the gas mains with a timer in 2009, but the timer has never worked in fog, so the harbour office keeps one licence open and one woman on the payroll. She carries a brass pole, a box of matches and a key that opens every lamp on the quay.",
            "She is not sentimental about the work. She is superstitious about it. A lamp lit before sunset is bad luck; a lamp left dark is worse. She talks to each one as she opens it, not because she believes the flame can hear her, but because the alternative is walking four miles in silence with her brother's name on the water.",
            "Now the harbour office wants to close the licence and hand the quay to a contractor. Ilsa agrees to train the replacement, a bored young man who asks why she bothers. She tries to explain, tells a joke instead, and watches it fail. That night she lights all forty-one lamps and leaves the key in the last one, where someone will have to climb to find it."
          ]
        },
        {
          id: "three-days-of-borrowed-light",
          kind: "storyline",
          title: "Three Days of Borrowed Light",
          created: "2026-12-10T16:05",
          seeds: ["Interstellar", "Station Eleven"],
          angle: "",
          fields: [
            { label: "Premise", value: "A village that sold its daylight must steal three days of it back before the solstice." },
            { label: "Beat 1", value: "The lamps go out at noon, and the village pretends it is a fault." },
            { label: "Beat 2", value: "The broker arrives to collect the remaining hours." },
            { label: "Beat 3", value: "A child finds the contract written in the margin of a hymn book." },
            { label: "Beat 4", value: "The village agrees to buy back the light with the only thing it owns." },
            { label: "Beat 5", value: "On the third night the sun rises at midnight, and nobody can look at it." },
            { label: "Turn", value: "The debt was never for light. It was for the habit of looking away." }
          ],
          prose: [
            "The village sold its daylight in a bad year and has been living on borrowed hours ever since. The lamps come on at noon and the roosters are kept in dark sheds so they do not get ideas. Children are taught to read by the clock rather than the sky. The contract is old, generous and entirely legal, which is the worst thing anyone has found to say about it.",
            "Three days before the solstice, the broker arrives to collect what remains. He is polite, well-dressed and carrying a ledger the size of a door. He explains that the village may keep its mornings if it surrenders its evenings, and the meeting goes on so long that the lamps burn through a week of credit.",
            "Then a child finds a second copy of the contract in the margin of a hymn book, and the village learns that the debt was never measured in light at all. It was measured in attention. On the third night the sun comes up at midnight, and every window in the village is dark, because nobody can bear to be seen looking."
          ]
        },
        {
          id: "the-boundary-commission",
          kind: "conflict",
          title: "The Boundary Commission",
          created: "2026-12-09T22:50",
          seeds: ["The Dark Knight", "Pulp Fiction"],
          angle: "",
          fields: [
            { label: "Sides", value: "The river farmers and the upland herders over a strip of land both maps call neutral." },
            { label: "Stakes", value: "Grazing rights, water rights and the authority of a commission that has never met." },
            { label: "Flashpoint", value: "A fence appears overnight along a line only one surveyor can see." }
          ],
          prose: [
            "The Boundary Commission was created forty years ago to settle a dispute that both sides insist is already settled. It has never met. Its members are appointed, paid and elderly, and its only output is a series of letters explaining why a meeting is not yet possible. In the meantime, the strip of land between the river and the uplands has been used by everyone and owned by no one.",
            "The farmers graze cattle on the low grass. The herders drive sheep through the same gate and claim the spring at the far end. Neither side has ever asked the Commission for permission, because asking would admit that the Commission has something to give. The arrangement works the way most arrangements work: badly, but for a long time.",
            "Then a fence appears overnight along a line only one surveyor can see. Both sides accuse the other. The surveyor, who is ninety-one and has never visited the site, writes a letter praising the fence as a temporary measure. The Commission schedules a meeting for the following spring, and the river rises before anyone can attend. Nobody goes. The farmers and herders repair the fence together, which is the first thing they have agreed on in forty years."
          ]
        }
      ]
    },

    {
      id: "night-shift",
      name: "Night Shift",
      modified: "2026-12-08T21:15",
      concepts: [
        {
          id: "the-glass-orchard",
          kind: "world",
          title: "The Glass Orchard",
          created: "2026-12-08T21:15",
          seeds: ["Piranesi", "Station Eleven"],
          angle: "",
          fields: [
            { label: "Rule one", value: "Fruit grows from recorded sound; a tree bears the shape of what it heard." },
            { label: "Rule two", value: "The orchard is silent during harvest, or the crop shatters." },
            { label: "Rule three", value: "Every tree keeps a listener, and a listener may not speak." },
            { label: "Tension", value: "The capital's new loudspeakers are making the trees bear glass instead of fruit." },
            { label: "Key place", value: "The Listening Wall, a brick wall that repeats the last thing said to it." }
          ],
          prose: [
            "The orchard was planted to remember a dead composer. Each tree grew from a recording of his voice, and each tree still bears the shape of the sound it heard. The fruit tastes of that voice — not the words, the room around them. Harvest is the only week of the year when the whole valley holds its breath and the listeners walk the rows in bare feet.",
            "A listener is chosen young and trained to keep silence the way a monk is trained to keep hours. The work is not passive. A tree that hears a quarrel will grow bitter fruit; a tree that hears a lullaby will grow fruit that falls early. The listeners walk at night, listening for the small disagreements between one row and the next, and they write everything down.",
            "Then the capital installs loudspeakers along the road, and the trees begin to bear glass. Thin, clear, perfectly shaped pears that ring when they fall. The listeners say the orchard is not dying. It is answering. The Ministry sends an inspector, who asks why nobody has simply turned the speakers off, and the oldest listener explains that the speakers are not the problem. The problem is that the trees have started to prefer them."
          ]
        },
        {
          id: "tomas-vey",
          kind: "character",
          title: "Tomas Vey, the Night Auditor",
          created: "2026-12-07T20:10",
          seeds: ["The Remains of the Day", "Beloved"],
          angle: "He never raises his voice",
          fields: [
            { label: "Role", value: "Night auditor at a hotel that has more rooms than the building can hold." },
            { label: "Want", value: "To find the guest who keeps checking in under his own name." },
            { label: "Need", value: "To admit he has been covering for someone he never met." },
            { label: "Wound", value: "His sister vanished from room 414 when they were children." },
            { label: "Voice", value: "Flat, meticulous, apologises to furniture." }
          ],
          prose: [
            "Tomas Vey has worked the night desk for eleven years and has never seen the fourth floor. The elevator opens on it only when the lobby is empty, and the register lists two hundred rooms in a building with one hundred and forty. Tomas does not mention this in his reports. He has learned that a discrepancy is only a problem when someone asks about it.",
            "His job is to reconcile the day's charges, count the till, and walk the corridors at three in the morning listening for anything that should not be running. He apologises to the furniture when he bumps it. He keeps a notebook of small wrongnesses: a door that is warm, a carpet that is wet, a phone that rings once and stops. He has not taken a holiday since 2019.",
            "Then a guest checks in under his own name. The signature matches his, the address matches his, and the room is 414. Tomas calls the number from the desk and hears his own voice answer. He does what he has always done in a crisis: he finishes the audit, prints the report, and leaves the discrepancy for the morning shift."
          ]
        },
        {
          id: "the-quiet-floor",
          kind: "conflict",
          title: "The Quiet Floor",
          created: "2026-12-06T19:45",
          seeds: ["The Dark Knight", "Godzilla Minus One"],
          angle: "",
          fields: [
            { label: "Sides", value: "The hotel's night staff against the management company that wants the fourth floor reopened." },
            { label: "Stakes", value: "Whether the floor stays sealed or becomes forty new rooms before the winter season." },
            { label: "Flashpoint", value: "A contractor's survey finds a corridor that is longer inside than the building." }
          ],
          prose: [
            "The fourth floor has been sealed since 1998, and the management company has decided it is wasted revenue. The night staff have decided it is something else. Neither side has evidence that would survive a hearing, which is why the argument has gone on for three years without ever becoming a decision. The company calls it a legacy floor. Neither side has produced the sealed log from 1998, which both claim proves their case.",
            "The staff's case is practical: the floor is cold, the wiring is wrong, and anyone who stays there reports the same dream. The company's case is simpler: forty rooms, a winter season, a return on investment. They hire a contractor to survey the floor, and the contractor finds a corridor that is longer inside than the building is outside. He is paid by the hour and takes his time.",
            "Both sides now want the survey suppressed, for opposite reasons. The company wants the floor reopened before anyone reads it. The staff wants it sealed before anyone walks it. The contractor, who is owed money by both, sends the report to the local paper and takes a long holiday. The night staff keep a copy in the drawer with the guest complaints."
          ]
        }
      ]
    },

    {
      id: "salt-and-static",
      name: "Salt & Static",
      modified: "2026-12-04T11:05",
      concepts: [
        {
          id: "the-last-honest-column",
          kind: "storyline",
          title: "The Last Honest Column",
          created: "2026-12-04T11:05",
          seeds: ["The Dark Side of the Moon", "Station Eleven"],
          angle: "",
          fields: [
            { label: "Premise", value: "A junior auditor finds one column in a city ledger that has never been altered." },
            { label: "Beat 1", value: "She copies it by hand, suspicious of a page that is too clean." },
            { label: "Beat 2", value: "The column begins to shrink, one entry a night." },
            { label: "Beat 3", value: "The Assembly offers her the job of erasing it properly." },
            { label: "Beat 4", value: "Her mentor admits he wrote the column as a child." },
            { label: "Beat 5", value: "The river rises, and the column is the only thing that balances." },
            { label: "Turn", value: "Honesty was the city's emergency valve, not its virtue." }
          ],
          prose: [
            "A page that has never been corrected is a page nobody uses. The auditor knows this before she knows anything else. She copies the column by hand because a copy cannot be quietly amended, and by the third night she has begun to feel protective of it. It is the only honest thing in the building.",
            "When the entries start disappearing, she assumes she is being tested. When the Assembly offers her a promotion, she assumes she is being bought. Both are true, and neither is the point. The column was never a record. It was a release valve, opened once a generation when the city needed to believe it could afford the flood.",
            "Her mentor is the one who explains it, in a room with no windows and a clock that has been stopped since the drought. He wrote the first entry when he was nine, copying his father's hand. The column has been copied ever since, by children, in secret, so that the city would always have one page it could point to and say: this part was true."
          ]
        },
        {
          id: "the-hush-service",
          kind: "faction",
          title: "The Hush Service",
          created: "2026-12-03T22:15",
          seeds: ["Pulp Fiction", "Alan Wake 2"],
          angle: "",
          fields: [
            { label: "Creed", value: "Silence is the only honest broadcast." },
            { label: "Method", value: "They jam distress calls and archive the last words of ships." },
            { label: "Leverage", value: "They own the frequencies nobody else can hear." },
            { label: "Weakness", value: "They cannot tell a recording from a reply." }
          ],
          prose: [
            "The Hush Service has one office, four hundred tapes and no flag. Its agents travel as radio operators, night clerks and the occasional lighthouse keeper. Their job is not to silence the sea. It is to make sure the sea is not answered by anyone who might believe it. The door has no handle on the outside.",
            "The archive is the service's real work: every last word of every lost ship, catalogued and played once, at night, for the agent who filed it. This is meant to be a courtesy. It is also a test. An agent who weeps at the tape is reassigned to filing; an agent who argues with it is promoted. There is no index, only a rule that every tape is listened to on the night it is filed.",
            "Lately the tapes have begun to include the agents' own voices, recorded in rooms they have never entered. The Service has a protocol for this, which is to say it has a drawer of unopened instructions. The current director has not opened the drawer. She listens to her own voice on the tape each night and has started to answer it, quietly, in the dark. She has begun to keep a second tape, unlabelled, in her coat."
          ]
        }
      ]
    }
  ],

  /* ------------------------------------------------- generated concept pool
   *
   * A prototype cannot call the model, so Generate returns one of these
   * prepared concepts for the chosen template. They exist only in this file.
   * Every one is standalone, like a real generated concept.
   */
  generated: {
    character: [
      {
        kind: "character",
        title: "Ilan Rook, the Debt Cartographer",
        fields: [
          { label: "Role", value: "Maps who owes whom, street by street." },
          { label: "Want", value: "To draw the first honest map of the city's debt." },
          { label: "Need", value: "To stop treating people as coordinates." },
          { label: "Wound", value: "His own family is listed as land." },
          { label: "Voice", value: "Wry, exact, trails off when lying." }
        ],
        prose: [
          "Ilan draws debts the way other cartographers draw rivers. A street is a claim, a bridge is a loan, a doorway is a name someone signed against a future they did not choose. His maps are beautiful and illegal, and the Assembly buys them under the table because they are also correct.",
          "He works from a room above a pawnshop, with a table too large for it and a window that looks onto the courthouse steps. Clients come at night. They bring receipts, IOUs, sometimes a single button from a coat they no longer own. Ilan listens, draws, and charges by the hour, which is the only honest rate he knows. The table is the only thing in the room that is not for sale. He has never refused a client, which is both his reputation and his problem.",
          "Then he finds his family's farm on a map he did not draw. It is listed as collateral, parcel by parcel, with his mother's signature at the bottom. The signature is genuine. The map is not the city he thought he was living in. He rolls it up, walks to the Assembly, and asks to see the original. The clerk has been expecting him. She does not ask his name; she asks for the map."
        ]
      },
      {
        kind: "character",
        title: "The Child Who Counts Doors",
        fields: [
          { label: "Role", value: "The only person who can count the city's unlisted doors." },
          { label: "Want", value: "To find the door that lets her mother back in." },
          { label: "Need", value: "To learn that a door can stay shut on purpose." },
          { label: "Wound", value: "She opened the wrong one when she was six." },
          { label: "Voice", value: "Blunt, impatient, hums to keep count." }
        ],
        prose: [
          "She counts doors because the city's ledger does not. Every building has one more than the plan shows: a door in a wall that has no room behind it, a door that opens onto a street with a different name. She keeps the count in chalk on the roof, where no inspector can reach. She has never counted the same door twice. The count is at eighty, which is a number she does not trust.",
          "Her mother went through one and did not come back. The child has been opening doors ever since, one a night, humming so she does not have to hear what is behind them. The neighbours leave their lights on for her. The landlord has stopped charging rent, which frightens her more than the doors.",
          "The eighty-first door is warm to the touch and smells like the kitchen she remembers. She stands there for a long time with the chalk in her hand. Then she does something she has never done before: she knocks. The answer, when it comes, is in her mother's voice, and it asks her not to open it. The child puts the chalk down, sits on the step, and does not count."
        ]
      }
    ],

    world: [
      {
        kind: "world",
        title: "The Breach Registry",
        fields: [
          { label: "Rule one", value: "Every wall records the name of the person who first crossed it." },
          { label: "Rule two", value: "A breach may be legalised by paying its weight in salt." },
          { label: "Rule three", value: "No registry may be read aloud inside a church." },
          { label: "Tension", value: "A wall has begun recording names of people who have not crossed yet." },
          { label: "Key place", value: "The Salt Vault beneath the east gate, where the counter sits." }
        ],
        prose: [
          "The city's walls are not a defence. They are a record. Every breach leaves a name in the stone, and the registry that grows there is the most complete account of the city's trespasses anyone has ever kept. Children are taught to cross only at the gates, and to think carefully about what they are willing to be written as.",
          "The registry is maintained by the Salt Vault, a low building with no windows and a queue that starts before dawn. A breach is legalised by weight: the heavier the trespass, the more salt. The clerks do not judge. They weigh, record, and stamp, and the stamp is the closest thing the city has to forgiveness. The queue is also the only place where a stranger will tell you what they have done.",
          "This winter the east wall begins recording names before they cross. The first is a ferryman who has not left his house in years. The second is a girl who has not been born. The registrar's office is doing what it has always done: charging salt by the stone and filing the future under pending. The ferryman has started to pack."
        ]
      },
      {
        kind: "world",
        title: "A Country Made of Stairs",
        fields: [
          { label: "Rule one", value: "Every district is one floor; travel is vertical and taxed by the step." },
          { label: "Rule two", value: "The poor live at the top because the rich fear the sky." },
          { label: "Rule three", value: "No stair may be named after a living person." },
          { label: "Tension", value: "The lowest floor is sinking and nobody above can agree who should move." },
          { label: "Key place", value: "The Landing, a platform that belongs to no floor." }
        ],
        prose: [
          "The country has no horizon. It has floors. A citizen's address is measured in steps from the sea gate, and a marriage between floors is still called a fall. The rich keep to the upper terraces, where the air is thin enough to feel like virtue, and the poor keep the rooms nearest the sky because nobody else will.",
          "Every stair is taxed, which means that movement itself is a kind of income. A worker who changes floors twice a day pays more than a landlord who never leaves the top. The tax is collected at turnstiles, by clerks who have never seen the sea, and the receipts are printed on paper thin enough to read through. They are the only paper the poor can afford to burn.",
          "Now the lowest floor is sinking a centimetre a week. The engineers say the stair tax is the only way to pay for a pump. The upper floors say the pump is unnecessary. The Landing, which belongs to no floor, has begun to fill with people who have stopped arguing and started measuring. They have brought chairs and a very long rope."
        ]
      }
    ],

    storyline: [
      {
        kind: "storyline",
        title: "What the Drought Remembers",
        fields: [
          { label: "Premise", value: "A drought uncovers a town that was paid to disappear." },
          { label: "Beat 1", value: "The reservoir drains and roofs surface with their names intact." },
          { label: "Beat 2", value: "The town's survivors arrive to claim houses the city says never existed." },
          { label: "Beat 3", value: "The city offers them water instead of deeds." },
          { label: "Beat 4", value: "A child finds the contract that sold the town to the reservoir." },
          { label: "Beat 5", value: "The survivors read the contract aloud at the dry gates." },
          { label: "Turn", value: "The town was not lost. It was collateral." }
        ],
        prose: [
          "Drought is a kind of archaeology. The reservoir goes down, and the town comes up: walls, chimneys, a church with its bell still in it. The maps say the valley was always empty. The maps were printed the year the water arrived, which should have been a clue.",
          "The survivors come back with deeds older than the reservoir. The city offers them tanks of water and the use of a hostel. The offer is generous in the way that a locked door is generous: it is a thing you can stand beside and describe. The survivors decline it, and camp in the dry basin instead, under roofs that are mostly sky.",
          "Then a child finds the contract in the flooded courthouse, and the valley gets its name back, and the name turns out to be a line item under acquisition. The survivors read it aloud at the dry gates, one clause per person, until the water board has to admit that a town can be sold and still be standing. The bell still rings."
        ]
      },
      {
        kind: "storyline",
        title: "The Second Sun",
        fields: [
          { label: "Premise", value: "A night-shift astronomer discovers a second sun that only exists on the observatory's oldest plates." },
          { label: "Beat 1", value: "She finds the extra light in a box of negatives nobody has opened since 1911." },
          { label: "Beat 2", value: "The observatory director calls it a flaw in the emulsion and confiscates the box." },
          { label: "Beat 3", value: "The plates begin arriving at her flat, one a week, posted from a town that no longer exists." },
          { label: "Beat 4", value: "She reconstructs the second sun and learns it has been moving closer for a century." },
          { label: "Beat 5", value: "On the night it should be visible, the sky is empty and the observatory is on fire." },
          { label: "Turn", value: "The second sun was never in the sky. It was in the lens, and the lens was looking back." }
        ],
        prose: [
          "The observatory sits on a hill above a town that switched off its streetlights in 1974 and never turned them back on. The night shift is one astronomer, a kettle, and a logbook that has to be signed in ink. She likes the quiet. She likes the way the dome turns like a slow animal settling down.",
          "The box of negatives is at the back of a cupboard, under a stack of star charts with the corners chewed. The plates are heavy and cold, and every one of them shows a second sun beside the first: faint, steady, in the same place for forty years. The director says emulsion flaw. She says nothing, and takes the box home.",
          "The plates keep arriving after that, one a week, posted from a town that was flooded in 1911. She measures the second sun against the first and finds it closer each decade. On the night it should be visible, she climbs the hill with a camera and a flask. The sky is empty. The observatory is on fire. In the lens, something is very bright."
        ]
      }
    ],

    faction: [
      {
        kind: "faction",
        title: "The Wet Committee",
        fields: [
          { label: "Creed", value: "Every flood is a decision someone made." },
          { label: "Method", value: "They sabotage dams in ways that look like weather." },
          { label: "Leverage", value: "They keep the rainfall records nobody else wants." },
          { label: "Weakness", value: "They can only agree on disasters." }
        ],
        prose: [
          "The Wet Committee has no office and no membership list. It has a room above a boatyard, a filing cabinet of rainfall records, and a rule that no one may say the word tragedy. A flood is a decision, they say, and a decision has an author, and an author can be named. The room smells of wet rope and carbon paper, and the cabinet is taller than the door.",
          "The Committee is at its best in a wet year. Its members appear at meetings they did not call, carrying maps of drains and lists of whose basement flooded last time. They are not engineers, but they know which engineer signed which report. They are not lawyers, but they know which clause allows a valve to be opened by hand. They keep the maps in a tin bath, because the ceiling leaks.",
          "They are not good at anything except disasters. In a dry year they argue about leaks and turn on one another. In a wet year they move like a single hand. The Committee knows this about itself and has started to wonder whether it is waiting for the flood or arranging one. The rainfall records are the only thing they agree on. When the rain finally comes, nobody can remember who called the meeting."
        ]
      },
      {
        kind: "faction",
        title: "The Quiet Engineers",
        fields: [
          { label: "Creed", value: "A city should be felt, not heard." },
          { label: "Method", value: "They build silent infrastructure and remove the plaques." },
          { label: "Leverage", value: "Every bridge in the capital is theirs." },
          { label: "Weakness", value: "They have no name to sign the work." }
        ],
        prose: [
          "The Quiet Engineers build things that do not announce themselves. A bridge that does not hum. A drain that does not gurgle. A set of stairs that takes the weight of a crowd without a single groan. Then they take the plaque off, because a plaque is a kind of noise. They time the work to the hour when the street is loudest, so the silence arrives unnoticed.",
          "They are the most trusted and least known guild in the capital. When a structure fails, the inquiry cannot find anyone to blame. When a structure holds, nobody thinks to thank them. Their contracts are verbal, their fees are paid in materials, and their apprentices are chosen by a test that involves standing very still in a busy room. Their only public building is a footbridge everyone uses and no one can name.",
          "Lately a junior member has begun signing her work in the concrete, where it can only be read from underneath. The guild has not punished her. It has asked her, politely, to stop, and she has agreed, politely, and continued. The next bridge will carry her initials, and nobody will know until it is demolished. The guild has started a list of her signatures, in a ledger it does not discuss with her."
        ]
      }
    ],

    conflict: [
      {
        kind: "conflict",
        title: "The Second Signature",
        fields: [
          { label: "Sides", value: "The Weighing House against the guild of ferrymen." },
          { label: "Stakes", value: "Control of the river's release schedule and the ferries' livelihood." },
          { label: "Flashpoint", value: "A release order appears with two signatures, both genuine." }
        ],
        prose: [
          "The release order is a single page, dated, witnessed and signed twice. Both signatures belong to the same official, and both are genuine. One is three years older than the other. The Weighing House says the older signature is the valid one. The ferrymen say the newer one is, and either way someone has been forging time. The clerk who stamped the newer one has been on leave since spring and cannot be reached.",
          "The official in question has been dead for two years, which is the only fact both sides agree on. The Weighing House has a stamp with his name and a clerk who is paid to use it. The ferrymen have a copy of the order and a lawyer who is paid to question it. Neither side can produce the man himself, though both have tried. The lawyer has started to bill by the letter, which is the only growth industry on the river.",
          "The river does not wait for the dispute. The ferries run on the schedule the water allows, and the schedule on the order is wrong by four hours. Four hours is a season's income. It is also enough time for a flood to arrive while the guild is still arguing at the gate, which is exactly what happens. The ferrymen lose the argument and keep the ferries running, because the water does not care who wins."
        ]
      },
      {
        kind: "conflict",
        title: "The Uncounted Shore",
        fields: [
          { label: "Sides", value: "The shore's residents against the city's ledger office." },
          { label: "Stakes", value: "Whether the shore exists on paper before the next flood." },
          { label: "Flashpoint", value: "A census taker is sent to count people the ledger says are already dead." }
        ],
        prose: [
          "The census taker arrives with a book that lists the shore as uninhabited. The people he meets are therefore not people, which makes the counting difficult. He tries to explain that he is only the field worker. They explain that he is the first official to visit in eleven years, and that the flood is due in six weeks. He has brought a tent, a camera and a list of questions that assume the answers.",
          "By the end of the first day he has filled three pages with names the ledger does not contain. By the end of the week the ledger office has sent a second taker to correct him. The two men share a room above the boathouse and argue about methodology until midnight, while the shore listens through the floor and learns how it is being described. The shore has started its own list, in a school exercise book, of everyone who has ever been told they are not there.",
          "The flood arrives on schedule. The ledger office, asked for the death toll, reports that the shore was uninhabited and that no toll applies. The census taker files his three pages anyway, in a separate envelope, with a note that says: these people were counted, and they were here. The second taker signs it too."
        ]
      }
    ]
  }
};
