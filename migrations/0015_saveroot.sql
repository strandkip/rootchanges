-- The fanf2/saveroot repository's zone transfers, 2014 to 2021, shown
-- beside the other sources so that its copies count towards
-- agreement (Joe, 20 December 2026). It is credited by its repository
-- (decision 0005). Its terms are not known, so nothing derived from it
-- is offered for download (decision 0010) until they are: Joe has
-- asked. Its journal is left out for now.
UPDATE sources SET usable = 1, derived = 0,
    note = 'Usable; nothing derived from it offered for download ' ||
    'until its terms are known (Joe, 20 December 2026).'
    WHERE name = 'saveroot';
