-- The root's name servers, their addresses and who originates them
-- (decision 0011, Joe, 20 December 2026). Each fact keeps where it came
-- from and when it was first and last seen, so that a history builds up.

-- The name servers named by the newest revision recorded, and when each
-- was last looked up in the DNS.
CREATE TABLE ns_names (
	name TEXT PRIMARY KEY,		-- lower case, no final dot
	first_serial INTEGER NOT NULL,
	last_serial INTEGER NOT NULL,
	checked_at INTEGER		-- ms; NULL until first looked up
);

-- Revisions whose name servers and glue have been recorded.
CREATE TABLE ns_recorded (
	serial INTEGER PRIMARY KEY,
	at INTEGER NOT NULL
);

-- A name server's addresses: from the root zone's glue, or from the DNS.
CREATE TABLE ns_addresses (
	name TEXT NOT NULL,
	address TEXT NOT NULL,		-- IPv4 dotted, IPv6 as RFC 5952
	provenance TEXT NOT NULL,	-- 'root zone glue' or 'dns'
	detail TEXT NOT NULL,		-- the serial, or the resolver and AD
	first_seen INTEGER NOT NULL,	-- ms
	last_seen INTEGER NOT NULL,
	PRIMARY KEY (name, address, provenance)
);
CREATE INDEX ns_addresses_seen ON ns_addresses (last_seen);

-- Who originates each address, by source.
CREATE TABLE origin_asns (
	address TEXT NOT NULL,
	source TEXT NOT NULL,		-- 'Team Cymru' or 'Cloudflare Radar'
	prefix TEXT NOT NULL,
	asn INTEGER NOT NULL,
	first_seen INTEGER NOT NULL,
	last_seen INTEGER NOT NULL,
	PRIMARY KEY (address, source, prefix, asn)
);

-- When each source was last asked about each address.
CREATE TABLE origin_checks (
	address TEXT NOT NULL,
	source TEXT NOT NULL,
	checked_at INTEGER NOT NULL,
	PRIMARY KEY (address, source)
);
