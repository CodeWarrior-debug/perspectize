package services

import "time"

// todoNow is the clock that user todos stamp their status start dates with.
// It is a package variable rather than a UserTodoService field because the
// service's struct lives in a file at its size ceiling; in-package tests pin it.
var todoNow = time.Now
