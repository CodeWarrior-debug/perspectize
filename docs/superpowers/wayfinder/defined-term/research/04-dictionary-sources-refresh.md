# Dictionary sources: refresh and second sources

Research added 2026-11-29 to support the [Defined term spec](../../../specs/2026-11-29-defined-term-content-type-design.md). It re-checks the chosen source from a local machine and looks at three openly licensed sources that [research 03](03-dictionary-source-reliability.md) did not cover. Claims I could not confirm are marked **UNVERIFIED**.

## Recommendation

Nothing here changes the owner's decision. **Wiktionary's `page/definition` endpoint stays the only v1 dictionary source**, and **Wiktionary `opensearch` is the proposed suggestion source** (ticket 12). The Definition `source` field is an enum from day one, so the three sources below can be added later as new values. Since ADR 0003 that field is a `CHECK`-constrained column on `term_definitions`, so each new source is a one-line migration widening the check:

| Source | Licence | Fit | When |
|---|---|---|---|
| Open English WordNet | CC BY 4.0 (no share-alike) | clean short glosses for common words; a bulk download, no live API we could confirm | later, if share-alike or Wiktionary HTML becomes a problem |
| Wikidata Lexemes | CC0 | thin: 2 senses for "worship" against Wiktionary's 10+ | not as a definition source; possibly as a stable id |
| Easton's Bible Dictionary (1897) | public domain | encyclopedic entries for biblical names, places and doctrines; dated | later, as a second "reference" source for theological terms |

## 1. Wiktionary re-probe (local machine, 2026-11-29)

`GET https://en.wiktionary.org/api/rest_v1/page/definition/{term}`, four requests from a home connection with a placeholder User-Agent (`dictionary-research-probe/0.1`, no contact):

| Term | Status | Time |
|---|---|---|
| `worship` | 200 | 0.85 s |
| `born again` | 200 | 0.32 s |
| `Holy Spirit` | 200 | 0.33 s |
| `sola_scriptura` | 200 | 0.71 s |

The shape matches research 03: `en[]` grouped by `partOfSpeech`, each `definitions[]` item has HTML `definition`, `examples` and `parsedExamples`. The first `worship` noun sense is "The devotion accorded to a deity or to a sacred object."

This supports research 03's view that the cloud 429s came from the shared egress pool. It does **not** close [ticket 13](../tickets/13-user-agent-contact-and-deploy-probe.md): that needs the real User-Agent contact and a probe from the deploy host.

**Stability.** RESTBase is still being deprecated, with no date for `page/definition`. Wikimedia Tech News in 2026 describes the math-rendering change as one of the last steps of the RESTBase/Mathoid deprecation, and the `rest_v1` interactive docs now redirect to the REST Sandbox ([RESTBase](https://www.mediawiki.org/wiki/RESTBase), [Tech News](https://www.mediawiki.org/wiki/Project:Tech_News)). The [API deprecation policy](https://www.mediawiki.org/wiki/API/Deprecation) treats disabling an endpoint as a major change, which suggests notice would come first (UNVERIFIED for this endpoint). The fallback is still the Kaikki bulk extract from research 03.

## 2. Wiktionary prefix search (for ticket 12)

`GET https://en.wiktionary.org/w/api.php?action=opensearch&search=hypost&limit=5&namespace=0&format=json` returned `hypostasis, hypostyle, hypostatize, hypostome, Hypostase` with page URLs. This is the MediaWiki Action API, not RESTBase, so the deprecation does not touch it. Two caveats:

- Results are page titles across all languages: `Hypostase` is German. The backend must check that each suggestion has an English section, or accept a word that later fetches no English definitions and is added as a term without a dictionary entry (which the map allows).
- It is prefix-only, with no typo tolerance. Datamuse is better at typos, but it needs a key from 2027-02-01 ([research 01](01-datamuse-suggestions.md)).

## 3. Open English WordNet

- **What it is.** A community fork of Princeton WordNet, with annual editions. The 2025 edition moves proper nouns into a separate "Open English Namenet"; a "2025 Plus" edition adds a curated set of them back ([downloads](https://en-word.net/downloads)).
- **Licence.** CC BY 4.0 ([en-word.net](https://en-word.net/lemma/wn), [GitHub](https://www.github.com/ekaf/english-wordnet)). Attribution, but **no share-alike**, which is simpler than Wiktionary's CC BY-SA ([research 02](02-wiktionary-licence-obligations.md)).
- **Access.** Downloads in WNDB, WN-LMF XML, RDF/Turtle and JSON. The site links "JSON API documentation", but `https://en-word.net/json/lemma/worship` returned a routing error. The HTML view is at `/lemma/<word>`. Treat it as a bulk load into our own tables, not a live API (live API UNVERIFIED).
- **Coverage.** Not run against research 03's test set (`born again`, `Holy Spirit`, `sola scriptura`, `hypostatic union`, `ex nihilo`); **UNVERIFIED**. WordNet is known to be thin on multi-word religious phrases, so check this before choosing it.

## 4. Wikidata Lexemes

- **Licence.** Wikidata's structured data is CC0 (no attribution needed). The search results did not quote the reuse page, so this is **UNVERIFIED** here, though it is the well-known Wikidata policy.
- **Probe.** `wbsearchentities&type=lexeme&search=worship` returned `L52444` (English, noun) and `L52445` (English, verb). `Special:EntityData/L52444.json` has **2 senses**: "exercise of religious devotion" and "honorific term". Wiktionary has 10 noun and 4 verb senses for the same word.
- **Counts.** A 2025 paper reports about 1.42 million lexemes across 1,379 languages ([ACL 2025](https://aclanthology.org/2025.ontolex-1.5.pdf)). A count of English senses through the Wikidata Query Service failed: WDQS was rate-limiting every client to 1 request per minute during an outage. **No current English count**.
- **Verdict.** Too thin to be a definition source. A lexeme id could later serve as a stable cross-reference on a term.

## 5. Easton's Bible Dictionary (1897)

- **Licence.** Public domain. Easton died in 1894, and CCEL marks its text "Public Domain -- Copy Freely" ([CCEL](https://ccel.org/ccel/easton/ebd/ebd.html), [Wikipedia](https://en.wikipedia.org/wiki/Easton%27s_Bible_Dictionary)).
- **Size.** About 3,960 to 4,000 entries ([Christianity.com](https://www.christianity.com/bible/dictionary.php?dict=ebd)). There is a JSON copy on Hugging Face ([JWBickel/BibleDictionaries](https://huggingface.co/datasets/JWBickel/BibleDictionaries/tree/main)), but its licence field and provenance are **UNVERIFIED**. Loading from the CCEL text is the safer choice.
- **Fit.** Entries are short articles, not one-line definitions, and their theology and scholarship are from the 1890s. It fits as a clearly labelled "Bible dictionary" source beside Wiktionary for terms such as "propitiation" or "atonement". It must not be read as a neutral dictionary. Showing it is a product decision for the owner, not part of v1.

## 6. Commercial sources (unchanged)

Research 03 and the map already rejected Merriam-Webster (non-commercial only, 1,000 queries per day) and Wordnik (no caching on the basic plan). I did not re-check paid sources such as Oxford Languages or WordsAPI. Their terms usually forbid storing definitions, and storing them is central to this design (Decision 9).

## Sources

- [RESTBase (MediaWiki)](https://www.mediawiki.org/wiki/RESTBase) · [Tech News](https://www.mediawiki.org/wiki/Project:Tech_News) · [API/Deprecation](https://www.mediawiki.org/wiki/API/Deprecation) · [Wikimedia REST API](https://www.mediawiki.org/wiki/Wikimedia_REST_API)
- [Open English WordNet downloads](https://en-word.net/downloads) · [english-wordnet on GitHub](https://www.github.com/ekaf/english-wordnet)
- [Wikidata: Lexicographical coverage](https://www.wikidata.org/wiki/Wikidata:Lexicographical_coverage) · [Lexemes, ACL 2025](https://aclanthology.org/2025.ontolex-1.5.pdf)
- [Easton's 1897 Bible Dictionary (CCEL)](https://ccel.org/ccel/easton/ebd/ebd.html) · [Wikipedia](https://en.wikipedia.org/wiki/Easton%27s_Bible_Dictionary) · [Hugging Face dataset](https://huggingface.co/datasets/JWBickel/BibleDictionaries/tree/main)
