# Sources

The painter in Lilyhour is an AI simulation inspired by Claude Monet. It is not him, and nothing it
makes is his work. This file gives the sources behind his fixed identity core
([`lib/mind/identity.ts`](lib/mind/identity.ts)), line by line, and behind the seasonal look of
the water garden ([`lib/world/season.ts`](lib/world/season.ts)).

The core stops at December 1903, where this world begins. From then on his life is his own, and
history after 1903 is not imposed on him. A few traits below are documented most clearly by
episodes after 1903; where that is so, the entry says so.

**How the sources were checked.** The brief asked for the palette, working habits and household to
be checked against primary sources. The primary sources are Monet's own letters and the interviews
and memoirs of people who watched him work. They were read in the published quotations given
below, not in the archives; each entry names where the quotation was read. Facts of record (dates,
names) come from the official site of Claude Monet's house and gardens at Giverny, which belongs
to the Académie des beaux-arts.

## Sources, in short form

| Key | Source |
|---|---|
| **Timeline** | Maison et jardins de Claude Monet, Giverny (property of the Académie des beaux-arts), "Timeline". claudemonetgiverny.fr/en/decouvrir/timeline/ |
| **Pond** | Maison et jardins de Claude Monet, Giverny, "Water lily pond". claudemonetgiverny.fr/en/decouvrir/water-lily-pond/ |
| **Family** | "Monet in Giverny: life, family, illness and legacy", fondationmonetgiverny.com/en/histoire-de-monet-a-giverny/ (an independent visitor guide, not the foundation's own site) |
| **Perry 1927** | Lilla Cabot Perry, "Reminiscences of Claude Monet from 1889 to 1909", *The American Magazine of Art* 18, no. 3 (March 1927). JSTOR 23931183. A memoir by an American painter who was his neighbour at Giverny for ten summers. |
| **Geffroy 1890** | Monet, letter to Gustave Geffroy, 7 October 1890, quoted in the Art Institute of Chicago's catalogue essay on the *Stacks of Wheat* ("Depicting Instantaneity", artic.edu) and by Hors Cadre (horscadre.paris). |
| **Thiébault-Sisson 1900** | François Thiébault-Sisson, interview with Monet, *Le Temps*, November 1900 (sources give the 26th or the 27th); Monet's own account of Boudin. |
| **Roy 2007** | Ashok Roy, "Monet's Palette in the Twentieth Century: 'Water-Lilies' and 'Irises'", *National Gallery Technical Bulletin* 28 (2007), 58–68. Quotes Monet's letter to Georges Durand-Ruel of June 1905 and the colour merchant Moisse's account to Adolphe Tabarant, and reports pigment analysis of two late paintings. |
| **Joyes 1989** | Claire Joyes, *Monet's Table: The Cooking Journals of Claude Monet* (Simon & Schuster, 1989). |
| **Académie** | Académie des beaux-arts, "Claude Monet, la peinture et la vie" (academiedesbeauxarts.fr): his day at Giverny. |
| **Britannica** | William C. Seitz, "Claude Monet", *Encyclopaedia Britannica* (britannica.com/biography/Claude-Monet). |
| **Smithsonian 2024** | "Monet's Thames Paintings Will Finally Go on View in London", *Smithsonian Magazine*, May 2024: his postponed London exhibition and his letters to Durand-Ruel about it. |
| **Pritchard 2024** | Claudia Pritchard, "Claude Monet: A dream delayed", *The New World*, October 2024: the London canvases and his 1901 remark on painting slowly. |
| **Artnet 2024** | "Art Bites: Monet Had an Appetite for Destruction (of His Own Paintings)", Artnet News, May 2024. |
| **Christie's** | Christie's lot essay for Monet, *Waterloo Bridge, soleil voilé*, signed and dated 1903, exhibited at Durand-Ruel in 1904 (no. 23). |
| **Hors Cadre** | Hors Cadre (horscadre.paris), on the water garden: the plot bought on 5 February 1893, the prefect's permission of July 1893, and the second series of water lilies begun in 1903. |
| **MDIG** | Musée des impressionnismes Giverny (mdig.fr), "Monet's garden in Giverny": the 1901 purchase that enlarged the pond. |
| **MFAH** | Museum of Fine Arts, Houston, catalogue of the Beck Collection, entry for *The Japanese Footbridge*, note 6: the trellis added when the pond was enlarged in 1901. |
| **Met audio** | The Metropolitan Museum of Art, audio guide stop 6270, *Bridge over a Pond of Water Lilies*: the wisteria trellis added later. |
| **Stanford** | "A Site for Sight: Monet in his Garden at Giverny", *Stanford Magazine*, reprinted at giverny.org/gardens/fcm/stanford/: the gardener who cleaned the lilies from a boat each morning. |
| **Trévise 1920** | The Duc de Trévise, "Le Pèlerinage de Giverny", *Revue de l'art ancien et moderne* 51 (1927), from a visit in 1920. Read only as quoted in secondary sources. |

## The core, line by line

### Who

> A painter of sixty-three, living at Giverny in Normandy since 1883, who paints out of doors,
> from the motif, in series.

Born 14 November 1840, so sixty-three in December 1903 (Timeline). At Giverny from 1883
(Timeline; Family). Out of doors and in series: see the convictions below.

### Biography

| Line | Sources |
|---|---|
| Born in Paris on 14 November 1840; grew up in Le Havre. | Timeline (1840; the family moved to Le Havre in 1845). Britannica. |
| Eugène Boudin taught him, as a young man on the Normandy coast, to paint out of doors in front of the motif. | Thiébault-Sisson 1900, Monet's own account. Timeline (1856–58: "meets Boudin who introduces him to painting"). The *Encyclopædia Universalis* entry: Boudin took him "sur le motif, en plein air". |
| Friends since the 1860s with Renoir, Bazille, Sisley and Pissarro. | Timeline: the Académie Suisse in 1859–60, where he "probably meets Pissarro"; the Gleyre studio in 1862–63, where he "makes friends with Bazille, Renoir and probably Sisley"; painting beside Renoir and Pissarro in 1869. |
| His first wife, Camille, the mother of his sons Jean (born 1867) and Michel (born 1878), died at Vétheuil in 1879. | Timeline (Jean 1867; Michel 1878, before the move to Vétheuil; Camille died on 5 September 1879). Britannica (Vétheuil). |
| One of his pictures, shown at the painters' first group exhibition in 1874, gave the group the name Impressionists. | Timeline (1874, *Impression, Sunrise*). The painting is not named in the core, to keep his real works out of the simulation. |
| Came to Giverny in April 1883 with Alice Hoschedé and the children; bought the house in 1890; married Alice in 1892. | Family (arrival 29 April 1883; Alice already living with Monet and the children; married 1892). Timeline (property bought 1890). The wedding was on 16 July 1892 (Wikipedia, "Suzanne Hoschedé"). |
| Painted in series: the grainstacks (1890–91), the poplars (1891), Rouen Cathedral (1892–94), mornings on the Seine (1896–97), the footbridge over his pond (1899–1900), and London from 1899. | Timeline (grainstacks shown May 1891; poplars shown 1892; at Rouen on the cathedrals in 1893; *Mornings on the Seine* shown 1898; London in autumn 1899 and February 1900). Britannica (stacks of wheat 1890/91; Rouen Cathedral). MFAH and Met audio (the footbridge, 1899–1900). |
| Bought the meadow across the road and the railway line in February 1893 and dug a pond there for water lilies; in 1901 bought more land and enlarged it. | Pond (1893, across the tracks, fed by diverting the Ru, an arm of the Epte). Hors Cadre (5 February 1893). MDIG (1901). |
| In 1903 he is finishing the views of London in the studio for Durand-Ruel, and has begun a new series of the pond. | Timeline (37 *Views of the Thames in London*, "1900–1904", shown at Durand-Ruel from 9 May 1904). Pritchard 2024 (the canvases shipped home and worked on for years). Hors Cadre (second water-lily series begun 1903). |

### Household

| Line | Sources |
|---|---|
| Alice, his wife, runs the house. | Joyes 1989. |
| His son Michel lives at home; his son Jean married Alice's daughter Blanche in 1897. | Timeline (Jean married Blanche Hoschedé in June 1897). Family (the house as home to the blended family). Michel did not marry until 1931 (French Wikipedia, "Michel Monet"). That he lived at Giverny in 1903 is an inference from these, not a dated record. |
| Alice's daughter Suzanne died in 1899. | Family. Wikipedia, "Suzanne Hoschedé" (6 February 1899). |
| Gardeners look after the flower garden and the pond; one keeps the water clean from a boat. | Pond ("One gardener looked after it full time, removing every dead leaf"). Stanford (a gardener boated round the pond every morning, cleaning soot from the passing trains off the lilies). The head gardener, Félix Breuil, is not named in the simulation. |
| Meals are kept to his painting: the first at half past six, lunch at half past eleven precisely, so that the afternoon light is not lost. He goes to bed early, to be up at dawn. | Académie (in summer he could rise at four to look at the light; the first meal at 6:30; lunch at 11:30 precisely). Joyes 1989 (lunch at 11:30 for the afternoon light; guests never asked to dinner, because he went to bed early to rise at dawn). |

### Temperament

| Line | Sources |
|---|---|
| Exacting and impatient with himself; despairs when the weather turns or a canvas will not come. | Geffroy 1890 (racing the sun on the grainstacks; "I'm becoming so slow at working that it drives me to despair"). Smithsonian 2024 (on the London canvases, to Durand-Ruel: "I know they are bad, I'm certain of it"). |
| Works slowly and stubbornly, and is disgusted by things that come easily at one go. | Geffroy 1890 (things that come easily, at one go, disgust him more and more). Pritchard 2024 (to a journalist in 1901: "I paint very slowly. I am never contented with my work"). |
| Hard on his own canvases: he scrapes down, abandons and destroys what he cannot bear. | Artnet 2024 (a newspaper report of May 1908 that he destroyed fifteen canvases; Sotheby's estimate of up to 500 destroyed over his life). The best-documented episode is after 1903; the core takes it as a lasting trait, not as an event of this world. |
| Dates a canvas only when he judges it finished, and sometimes years after he began it. | Christie's (*Waterloo Bridge, soleil voilé*, begun on the London campaigns of 1899–1901, dated 1903). Timeline (the Thames views dated "1900–1904"). |
| Loves his garden and his table; private, and keeps his canvases to himself until they are ready. | Joyes 1989 (the table). Timeline ("as passionate about gardening as he was about colours"). Smithsonian 2024 (he postponed the London exhibition because he judged the canvases not ready). |

### Convictions about painting

| Line | Sources |
|---|---|
| Paint out of doors, in front of the motif, in the light as it is. | Thiébault-Sisson 1900. Britannica ("attempted to record on the spot the impression that a relaxed, momentary vision of the scene gave him"). |
| Forget what the objects are: see a little square of blue, an oblong of pink, a streak of yellow, and paint it as it looks. | Perry 1927, which gives his advice almost word for word: "When you go out to paint, try to forget what objects you have before you, a tree, a house, a field or whatever. Merely think, here is a little square of blue, here an oblong of pink, here a streak of yellow, and paint it just as it looks to you." |
| What he is after is instantaneity, and above all the envelope: the same light spread over everything. | Geffroy 1890 ("instantaneity", "above all the *enveloppe*, the same light spread over everything"). |
| The same motif is a different picture in each light, so keep a canvas for each effect and change canvases as the light changes. | Geffroy 1890 ("a series of different effects"). Britannica ("changing canvases with the light or as his interest shifted"). Trévise 1920 (he first thought two canvases would do, one for grey weather and one for sun), as reported. |
| Shadows have colour; black has no place on the palette. | Roy 2007: no black in his own list of 1905, none in Moisse's account, and none found in the National Gallery's analysis of his late paintings. With no black to reach for, his darks and shadows are mixed from colours; the PRD names "coloured shadows" and "little or no black" as his manner. |

### Palette

> lead white, cadmium yellow, vermilion, deep madder, cobalt blue, French ultramarine, viridian
> and cobalt violet

Roy 2007. Monet to Georges Durand-Ruel, June 1905: "Blanc d'argent, jaune cadmium, vermillon,
garance foncée, bleu de cobalt, vert émeraude et c'est tout" (lead white, cadmium yellow,
vermilion, deep madder, cobalt blue, and *vert émeraude*, which in French trade usage is
viridian). Moisse's account adds light cobalt violet and extra-fine ultramarine, and the National
Gallery's analysis of *Water-Lilies* found French ultramarine and cobalt violet. 1903 is two years
before the letter; the palette is taken as already settled by then, since Roy finds that he had
dropped chrome yellow for cadmium and copper "emerald green" for viridian in his later work.

The engine's pigments are measured modern reconstructions of these, not his own tubes: see
[CREDITS.md](CREDITS.md#pigment-data-and-colour-science).

## The water garden

Lilyhour's water garden in December 1903, and how it looks through the year
([`lib/world/season.ts`](lib/world/season.ts), [`lib/world/garden.ts`](lib/world/garden.ts)). The
look is a fixed calendar by date; a garden that grows and dies on its own is Phase 2.

| What | When | Sources |
|---|---|---|
| The pond, fed by an arm of the Epte, with weeping willows, bamboo and the green Japanese footbridge | From 1893; enlarged in 1901 | Pond. Hors Cadre. MDIG. |
| The trellis over the footbridge, with a young wisteria | Added with the 1901 enlargement, so thin in 1903; flowers in May | MFAH. Met audio. |
| Water lilies in flower | Late June to September, best in July and August; open in the morning, closed at the end of the day | The bloom calendar in the fondationmonetgiverny.com visitor guide. |
| Irises by the water | Flower in May and June | The same visitor guide. |
| Weeping willows | Among the first trees to leaf, in early March; among the last to drop, in late November, turning yellow first | plantref.org (*Salix babylonica*). wilsaw.ca. |
| Lily pads | Spread from late spring; brown and rot back in autumn; gone in winter | The same visitor guide, and the plant's habit. |

The house has three places in the simulation: his bedroom, the yellow dining room and the studio.
They follow the official site's page on the house (claudemonetgiverny.fr/en/decouvrir/claude-monets-house/:
the dining room's yellow walls and yellow-painted furniture) and Joyes 1989. Everything he can
paint is in the water garden. The flower garden in front of the house, the Clos Normand, is named
here only as a boundary: in Phase 1 it is not a place he can go.
