package postgres

import "time"

// storeNow is the clock the GORM repositories stamp rows with (updated_at,
// imported_at). Production code leaves it as the wall clock; it is a package
// variable so in-package tests can pin the timestamps they write.
var storeNow = time.Now
