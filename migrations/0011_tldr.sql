-- Two more archives, of zone transfers from the root servers, for a
-- second source before ZONEMD (Joe, 20 December 2026): TLDR, July 2016
-- to January 2019, and TLDR-2, a fork whose history starts afresh in
-- September 2022. They are credited by their repositories (decision
-- 0005). Shown, so that their copies count beside IANA's corpus; not
-- offered for download, since neither repository has a licence.
INSERT INTO sources (name, title, url, credit, usable, note, terms,
    downloads) VALUES
	('tldr', 'TLDR', 'https://github.com/mandatoryprogrammer/TLDR',
	    'Zone transfers from several root servers, every few hours from July 2016 to January 2019, from the mandatoryprogrammer/TLDR repository on GitHub.',
	    1, 'Usable, its files not downloadable (Joe, 20 December 2026).',
	    'Unknown: the repository has no licence.', 0),
	('tldr-2', 'TLDR-2', 'https://github.com/flotwig/TLDR-2',
	    'Zone transfers from several root servers, every few hours from September 2022, from the flotwig/TLDR-2 repository on GitHub, which carries on from TLDR.',
	    1, 'Usable, its files not downloadable (Joe, 20 December 2026).',
	    'Unknown: the repository has no licence.', 0);
