package services

import "regexp"

// isbnRe matches a normalised ISBN-10 (9 digits + digit or X) or ISBN-13
// (13 digits). Input is normalised by normalizeISBN first.
var isbnRe = regexp.MustCompile(`^(?:\d{9}[0-9X]|\d{13})$`)

// isValidISBN reports whether a normalised string is a well-formed ISBN-10 or
// ISBN-13 whose check digit matches. The check digit is what separates a real
// ISBN from a mistyped one: Open Library resolves some checksum-invalid numbers
// (e.g. 9999999999999) to an unrelated record, so shape alone is not enough.
func isValidISBN(isbn string) bool {
	if !isbnRe.MatchString(isbn) {
		return false
	}
	if len(isbn) == 13 {
		return isbn13CheckOK(isbn)
	}
	return isbn10CheckOK(isbn)
}

// isbn13CheckOK: digits weighted 1,3,1,3,… must sum to a multiple of 10.
func isbn13CheckOK(isbn string) bool {
	sum := 0
	for i := 0; i < 13; i++ {
		d := int(isbn[i] - '0')
		if i%2 == 1 {
			d *= 3
		}
		sum += d
	}
	return sum%10 == 0
}

// isbn10CheckOK: digits weighted 10…1 must sum to a multiple of 11, with a
// trailing X counting as 10.
func isbn10CheckOK(isbn string) bool {
	sum := 0
	for i := 0; i < 10; i++ {
		var d int
		if isbn[i] == 'X' {
			d = 10
		} else {
			d = int(isbn[i] - '0')
		}
		sum += d * (10 - i)
	}
	return sum%11 == 0
}
