package resolvers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strconv"

	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/auth"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/adapters/graphql/model"
	"github.com/CodeWarrior-debug/perspectize/backend/internal/core/domain"
	portservices "github.com/CodeWarrior-debug/perspectize/backend/internal/core/ports/services"
)

// errImportsNotConfigured is returned when the server was started without an ImportService.
var errImportsNotConfigured = errors.New("imports are not configured on this server")

func (r *Resolver) imports() (portservices.ImportService, error) {
	if r.ImportService == nil {
		return nil, errImportsNotConfigured
	}
	return r.ImportService, nil
}

// Items is the resolver for the items field: every staged row in one query.
func (r *importJobResolver) Items(ctx context.Context, obj *model.ImportJob) ([]*model.ImportItem, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	jobID, err := strconv.Atoi(obj.ID)
	if err != nil {
		return nil, fmt.Errorf("invalid import id: %s", obj.ID)
	}
	items, err := svc.ListImportItems(ctx, jobID)
	if err != nil {
		return nil, importError(err)
	}
	out := make([]*model.ImportItem, len(items))
	for i, it := range items {
		out[i] = importItemToModel(it)
	}
	return out, nil
}

// CreateImportJob is the resolver for the createImportJob field. Admin only (enforced in the service).
func (r *mutationResolver) CreateImportJob(ctx context.Context, input model.CreateImportJobInput) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	job, err := svc.CreateImportJob(ctx, actor, modelToCreateImportJobInput(input))
	if err != nil {
		return nil, importError(err)
	}
	return importJobToModel(job), nil
}

// StageImportFromFile is the resolver for the stageImportFromFile field. Admin
// only (enforced in the service); the whole file is validated before any row is saved.
func (r *mutationResolver) StageImportFromFile(ctx context.Context, input model.StageImportFromFileInput) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	in, err := modelToStageImportFileInput(input)
	if err != nil {
		return nil, importError(err)
	}
	job, err := svc.StageImportFromFile(ctx, actor, in)
	if err != nil {
		return nil, importError(err)
	}
	return importJobToModel(job), nil
}

// UpdateImportJobDescription is the resolver for the updateImportJobDescription
// field. Only the requester may edit it; the service enforces that.
func (r *mutationResolver) UpdateImportJobDescription(ctx context.Context, input model.UpdateImportJobDescriptionInput) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	job, err := svc.UpdateImportJobDescription(ctx, actor, input.JobID, input.Description)
	if err != nil {
		return nil, importError(err)
	}
	return importJobToModel(job), nil
}

// AddImportJobSources is the resolver for the addImportJobSources field. Who may
// add, and when, is enforced in the service.
func (r *mutationResolver) AddImportJobSources(ctx context.Context, input model.AddImportJobSourcesInput) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	sources := make([]domain.CreateImportSourceInput, len(input.Sources))
	for i, s := range input.Sources {
		sources[i] = domain.CreateImportSourceInput{SourceType: s.SourceType, Ref: s.Ref, Role: s.Role}
	}
	job, err := svc.AddImportJobSources(ctx, actor, input.JobID, sources)
	if err != nil {
		return nil, importError(err)
	}
	return importJobToModel(job), nil
}

// ReviewImportJob is the resolver for the reviewImportJob field.
func (r *mutationResolver) ReviewImportJob(ctx context.Context, input model.ReviewImportJobInput) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	note := ""
	if input.Note != nil {
		note = *input.Note
	}
	job, err := svc.ReviewImportJob(ctx, actor, int(input.JobID), input.Approve, note)
	if err != nil {
		return nil, importError(err)
	}
	return importJobToModel(job), nil
}

// SetImportItemsExcluded is the resolver for the setImportItemsExcluded field.
func (r *mutationResolver) SetImportItemsExcluded(ctx context.Context, input model.SetImportItemsExcludedInput) (int, error) {
	svc, err := r.imports()
	if err != nil {
		return 0, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return 0, fmt.Errorf("access denied: authentication required")
	}
	ids := make([]int, len(input.ItemIds))
	for i, id := range input.ItemIds {
		ids[i] = int(id)
	}
	n, err := svc.SetItemsExcluded(ctx, actor, int(input.JobID), ids, input.Excluded)
	if err != nil {
		return 0, importError(err)
	}
	return n, nil
}

// CloseImportJob is the resolver for the closeImportJob field.
func (r *mutationResolver) CloseImportJob(ctx context.Context, input model.CloseImportJobInput) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	job, err := svc.CloseImportJob(ctx, actor, int(input.JobID), input.Closed)
	if err != nil {
		return nil, importError(err)
	}
	return importJobToModel(job), nil
}

// RequestedBy is the resolver for the requestedBy field (users are a cached lookup).
func (r *importJobResolver) RequestedBy(ctx context.Context, obj *model.ImportJob) (*model.User, error) {
	u, err := r.userByID(ctx, obj.RequesterUserID)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return userDomainToModel(u), nil
}

// ImportItems is the resolver for the importItems field.
func (r *mutationResolver) ImportItems(ctx context.Context, input model.ImportItemsInput) (*model.ImportItemsResult, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	res, err := svc.ImportItems(ctx, actor, input.JobID, input.ItemIds)
	if err != nil {
		return nil, importError(err)
	}
	return &model.ImportItemsResult{
		Queued:           res.Queued,
		AlreadyInLibrary: res.AlreadyInLibrary,
		AlreadyQueued:    res.AlreadyQueued,
		Excluded:         res.Excluded,
		NotFound:         res.NotFound,
	}, nil
}

// ImportJobs is the resolver for the importJobs field.
func (r *queryResolver) ImportJobs(ctx context.Context, includeClosed *bool) ([]*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	viewer, _ := auth.ForContext(ctx)
	jobs, err := svc.ListImportJobs(ctx, viewer, includeClosed != nil && *includeClosed)
	if err != nil {
		return nil, importError(err)
	}
	out := make([]*model.ImportJob, len(jobs))
	for i, j := range jobs {
		out[i] = importJobToModel(j)
	}
	return out, nil
}

// ImportJob is the resolver for the importJob field. Null for an unknown id.
func (r *queryResolver) ImportJob(ctx context.Context, id string) (*model.ImportJob, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	jobID, err := strconv.Atoi(id)
	if err != nil {
		return nil, nil
	}
	viewer, _ := auth.ForContext(ctx)
	job, err := svc.GetImportJob(ctx, viewer, jobID)
	if err != nil {
		return nil, importError(err)
	}
	if job == nil {
		return nil, nil
	}
	return importJobToModel(job), nil
}

// ImportItemDetails is the resolver for the importItemDetails field. Null for an unknown id.
func (r *queryResolver) ImportItemDetails(ctx context.Context, id string) (*model.ImportItemDetails, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	itemID, err := strconv.Atoi(id)
	if err != nil {
		return nil, nil
	}
	d, err := svc.GetImportItemDetails(ctx, itemID)
	if err != nil {
		return nil, importError(err)
	}
	if d == nil {
		return nil, nil
	}
	return importItemDetailsToModel(d), nil
}

// importError maps service errors to client messages. Input and not-found
// messages are written for users; anything else is logged and hidden.
func importError(err error) error {
	switch {
	case errors.Is(err, domain.ErrForbidden), errors.Is(err, domain.ErrInvalidInput), errors.Is(err, domain.ErrNotFound):
		return err
	case errors.Is(err, domain.ErrYouTubeAPI):
		return fmt.Errorf("YouTube refused the request; check the channel and try again later")
	}
	slog.Error("import operation failed", "error", err)
	return fmt.Errorf("failed to process import")
}

// ImportProgress is the resolver for the importProgress subscription. The
// service's channel already throttles (at most two messages a second) and
// keeps only the latest snapshot, so this only maps and forwards.
func (r *subscriptionResolver) ImportProgress(ctx context.Context, jobID string) (<-chan *model.ImportProgress, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, ok := auth.ForContext(ctx)
	if !ok {
		return nil, domain.ErrForbidden
	}
	id, err := strconv.Atoi(jobID)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid import id", domain.ErrInvalidInput)
	}
	in, err := svc.SubscribeImportProgress(ctx, actor, id)
	if err != nil {
		return nil, importError(err)
	}
	return forward(ctx, in, importProgressToModel), nil
}

// ImportListingProgress is the resolver for the importListingProgress subscription.
// The service's channel keeps only the latest state and is throttled, and the
// service enforces the admin check, so this only maps and forwards.
func (r *subscriptionResolver) ImportListingProgress(ctx context.Context, jobID string) (<-chan *model.ImportListingProgress, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, ok := auth.ForContext(ctx)
	if !ok {
		return nil, domain.ErrForbidden
	}
	id, err := strconv.Atoi(jobID)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid import id", domain.ErrInvalidInput)
	}
	in, err := svc.SubscribeListingProgress(ctx, actor, id)
	if err != nil {
		return nil, importError(err)
	}
	return forward(ctx, in, importListingProgressToModel), nil
}

// SetImportItemLabels is the resolver for the setImportItemLabels field. Admin
// only (enforced in the service).
func (r *mutationResolver) SetImportItemLabels(ctx context.Context, input model.SetImportItemLabelsInput) (*model.SetImportItemLabelsResult, error) {
	svc, err := r.imports()
	if err != nil {
		return nil, err
	}
	actor, err := auth.RequireAuth(ctx)
	if err != nil {
		return nil, fmt.Errorf("access denied: authentication required")
	}
	items := make([]domain.ItemLabels, len(input.Items))
	for i, it := range input.Items {
		if it == nil {
			return nil, importError(fmt.Errorf("%w: entry %d is empty", domain.ErrInvalidInput, i+1))
		}
		items[i] = domain.ItemLabels{ExternalID: it.ExternalID, Labels: it.Labels}
	}
	result, err := svc.SetImportItemLabels(ctx, actor, input.SourceID, items)
	if err != nil {
		return nil, importError(err)
	}
	return &model.SetImportItemLabelsResult{
		ItemsUpdated:       result.ItemsUpdated,
		PagesUpdated:       result.PagesUpdated,
		UnknownExternalIds: stringsOrEmpty(result.UnknownExternalIDs),
	}, nil
}
