# TheSQuaD web site

You edit text files in `content/`. One script, `squad.py`, turns them into the site in both languages.

```
python -m pip install -r requirements.txt    # once (Python 3.11 or newer)
python squad.py serve                        # preview at http://localhost:8000
```

The preview rebuilds and reloads each time you save a file. If something is wrong, it says which file and why, at the bottom of the page.

## Add a paper

```
python squad.py add 10.1103/PhysRevLett.134.070802
python squad.py add 2612.29320
```

This fetches the reference from Crossref or arXiv and puts it in `content/publications.bib`. Everything else follows by itself: the publications page, the home page, the chart, and the page of each group member who is an author.

**When a preprint is published,** add its DOI the same way. The existing entry is updated in place and keeps its arXiv link. `python squad.py check` asks arXiv which preprints have been published and prints the command to run for each.

You can also edit `publications.bib` by hand, or paste BibTeX into it. It is an ordinary BibTeX file.

Authors are matched to group members by surname and first initial. If someone publishes under a different surname, add `author: Surname` to their file (or to their line in `alumni.yml`).

## The two languages

French and English are always in the same file, so you never have to look for the other version.

- Long text: French under `=== fr ===`, English under `=== en ===`.
- Short text: `{fr: Lecture de qubits, en: Qubit readout}`.

If a translation is missing, the page shows the other language, and `python squad.py check` lists it.

## People

| To… | Do this |
|---|---|
| Add someone | `python squad.py new person "Marie Tremblay"`, fill in the file it creates, and put `marie-tremblay.jpg` beside it |
| Change someone's page | Edit `content/people/their-name.md` |
| Move someone to the alumni | In their file, add `alumni: phd` and `now: {fr: "…", en: "…"}`. Their page stays online |
| Add a former member without a page | Add a line to `content/alumni.yml` |

Without a photo, a person is shown as the vacuum state until you add one. Photos are cropped to a square around the upper middle and resized for you.

## News

`python squad.py new news "Title"` creates `content/news/<date>-title.md`. Write both languages in it. For a picture, put a file with the same name beside it: a `.jpg` or `.webp` is cropped like a photo, a `.png` is shown whole like a plot.

To show a paper's full reference in a news item, add `paper: BibKey` at the top.

## Links inside a text

- `[our readout proposal](@Blais2004cavity)` links to a paper.
- `[Alex](#alex-chapple)` links to a person, `[join us](#join)` to a page.

The build stops with a message if the paper or person does not exist.

## Where everything is

| File | Content |
|---|---|
| `content/publications.bib` | All papers |
| `content/people/`, `content/alumni.yml` | Current and former members |
| `content/news/` | News |
| `content/research/` | The four research themes |
| `content/pages/` | Text of the home, group and join pages, including open positions |
| `content/figures.yml` | Captions of the live figures |
| `content/words.yml` | Buttons and labels |
| `content/site.yml` | Menu, addresses, job titles, videos, quotes, partners |
| `theme/static/logo-mark.svg`, `logo-badge.svg`, `icon.svg` | Logo: page header, page footer, browser tab. To change it, replace these three files |
| `theme/static/fonts/` | The two typefaces, served from the site itself so that visitors contact no other server |
| `theme/` | Design: templates, `style.css`, and the simulations (`readout.js`, `figures.js`) |

## Publish

Every change to the `main` branch of [ablaisIQ/ablaisIQ.github.io](https://github.com/ablaisIQ/ablaisIQ.github.io) is published at <https://ablaisiq.github.io/> within a few minutes. If a file has a mistake, the site stays as it was and the **Actions** tab shows the message.

You can do it all from a browser: edit files on github.com, or add a paper with **Actions > Publish > Run workflow** and its DOI.

The site is plain files, so any other web server works too: `python squad.py build` writes everything to `public/`.

To move it to circuitqedsherbrooke.ca, enter that name under **Settings > Pages > Custom domain** and point the domain's DNS to GitHub. Until then, search engines are told that the addresses on circuitqedsherbrooke.ca are the official ones (`url` in `content/site.yml`).

## Software updates

The versions of everything the site is built with are fixed, in `requirements.txt` and in `.github/workflows/publish.yml`, so nothing changes until you decide to. Once a year or so, or if GitHub warns that something is out of date, raise the numbers, check the preview, and push.
