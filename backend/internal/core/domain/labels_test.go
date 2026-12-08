package domain_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
)

func TestNormaliseLabels(t *testing.T) {
	got, err := domain.NormaliseLabels([]string{" Political ", "History", "Political"})
	require.NoError(t, err)
	assert.Equal(t, []string{"Political", "History"}, got)

	got, err = domain.NormaliseLabels([]string{})
	require.NoError(t, err)
	assert.Nil(t, got)

	many := make([]string, domain.MaxLabelsPerItem+1)
	for i := range many {
		many[i] = fmt.Sprint(i)
	}
	_, err = domain.NormaliseLabels(many[:domain.MaxLabelsPerItem])
	assert.NoError(t, err)
	_, err = domain.NormaliseLabels(many)
	assert.ErrorIs(t, err, domain.ErrInvalidInput)

	_, err = domain.NormaliseLabels([]string{strings.Repeat("é", domain.MaxLabelChars)})
	assert.NoError(t, err)
	_, err = domain.NormaliseLabels([]string{strings.Repeat("é", domain.MaxLabelChars+1)})
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
	_, err = domain.NormaliseLabels([]string{"  "})
	assert.ErrorIs(t, err, domain.ErrInvalidInput)
}
