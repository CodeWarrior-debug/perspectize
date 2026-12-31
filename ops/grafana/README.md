# Grafana dashboards and alert rules

Dashboards and alert rules for Perspectize, kept as code. They run locally in the
observability tracer stack and are later imported into Grafana Cloud. Runbook:
[.docs/OBSERVABILITY.md](../../.docs/OBSERVABILITY.md).

```
ops/grafana/
├── dashboards/perspectize-api.json      # API dashboard (datasource = $datasource variable)
├── dashboards/perspectize-hot-paths.json # Speed of the main operations (datasources = $loki, $tempo)
├── alerts/perspectize-alerts.yaml       # Grafana-managed alert rules (file-provisioning format)
└── provisioning/dashboards.yaml         # local-only dashboard provider for otel-lgtm
```

These are **tracer drafts**. The plan (Task 14 Step 4) is for a human to import them,
adjust them in the Grafana UI, then export them back over these files. The JSON/YAML
in git is the source of truth.

## Local: how the provisioning is mounted

`docker-compose.observability.yml` runs `grafana/otel-lgtm:0.34.0`. Its Grafana runs
from `/otel-lgtm/grafana`, so the provisioning root is
`/otel-lgtm/grafana/conf/provisioning`. The image's own `datasources/` and
`dashboards/` providers live there too
([docker-otel-lgtm `docker/Dockerfile`](https://github.com/grafana/docker-otel-lgtm/blob/v0.34.0/docker/Dockerfile),
README section "Add custom dashboards"). The files are mounted read-only:

| Repo file | Container path |
|---|---|
| `provisioning/dashboards.yaml` | `/otel-lgtm/grafana/conf/provisioning/dashboards/perspectize.yaml` |
| `dashboards/` | `/otel-lgtm/grafana/conf/provisioning/dashboards/perspectize/` |
| `alerts/perspectize-alerts.yaml` | `/otel-lgtm/grafana/conf/provisioning/alerting/perspectize-alerts.yaml` |

Grafana reads provisioning only at startup. After editing a file, restart the container
with `docker compose -f docker-compose.demo.yml -f docker-compose.observability.yml restart lgtm`.
Dashboards show up in the **Perspectize** folder. The alert rule is under
Alerting → Alert rules → Perspectize → `perspectize-api`.

The datasource UIDs that otel-lgtm provisions (`docker/grafana-datasources.yaml`) are
`prometheus`, `tempo` and `loki`.

**Editing workflow:** `allowUiUpdates: true` lets you change the dashboard in the UI.
Save it, then export it as JSON with the "share externally / use in another instance"
option **off** (that option adds `__inputs`, which file provisioning doesn't accept).
Copy the JSON over the matching file in `dashboards/` and restart `lgtm`. Provisioned alert rules
can't be edited in the UI. Change the YAML and restart instead.

## Grafana Cloud: importing later

### Dashboard

1. Dashboards → New → Import, then upload `dashboards/perspectize-api.json`.
2. At the top of the dashboard, set the **Prometheus** picker (the `$datasource`
   template variable) to the stack's Prometheus datasource. It's usually named
   `grafanacloud-<stack>-prom`. Every panel, the `$job`/`$operation` variables and the
   "Deploys" annotation follow that variable, so nothing else needs changing.
3. Save. To make that datasource the saved default, save with "Save current variable
   values as dashboard default" ticked.

The queries filter on `job`, not `service_name`. Prometheus's OTLP translation sets
`job` from `service.name` (`service.namespace/service.name` when a namespace is set),
and Grafana Cloud does the same. So the same PromQL works in both places. If Cloud
reports a different `job` value, the `$job` picker's regex `/perspectize-backend/`
still matches it.

### Hot paths dashboard

`dashboards/perspectize-hot-paths.json` is exported from the Grafana Cloud dashboard of the
same uid. Import it the same way; its **Loki** and **Tempo** pickers replace the Prometheus one.

- **Edits go both ways by hand.** Grafana Cloud does not read this repo. After editing the
  dashboard in Cloud, export it over the file; after editing the file, re-import it.
- **Operation names are listed in the dashboard** (the `views`, `persp` and `adds` variables, plus
  the name mappings on the summary table). When a listed GraphQL operation is renamed, or a new
  content type gets its own add mutation, update both. A stale name shows "No calls", not an error.
- **It reads logs and traces, not Prometheus.** At low traffic a counter series often starts above
  zero, so `increase()`/`rate()` miss most calls. History is limited to log/trace retention.
- **Trace queries need `with(exemplars=false)`.** Grafana expressions (the Database line) reject
  the exemplar frames Tempo otherwise returns.

### Alert rules

Provisioned alert rules can't use dashboard template variables. The YAML hard-codes
`datasourceUid: prometheus` (the local uid). Grafana Cloud has no filesystem
provisioning, so use one of these options:

- **UI (simplest, matches the plan's import-then-export flow), once per rule:**
  1. Alerting → Alert rules → New alert rule. Paste query A's PromQL from the YAML and
     pick the Cloud Prometheus datasource.
  2. Add reduce B (Last, "Drop non-numeric values") and threshold C (the rule's value in
     the YAML). Set the rule's pending period, no-data → OK, folder `Perspectize` and
     the rule's group (`perspectize-api` or `perspectize-source-data`).
  3. Then More → Export → YAML, and commit the export over `alerts/perspectize-alerts.yaml`.
- **Provisioning HTTP API:** replace `datasourceUid: prometheus` with the Cloud uid.
  Find it under Connections → Data sources → the Prometheus datasource, where it's the
  last URL segment. Then `POST /api/v1/provisioning/alert-rules` with a service-account
  token (Editor). The rule body takes the same fields as a rule in the YAML
  (`uid`, `title`, `condition`, `data`, `for`, `noDataState`, `execErrState`, `labels`,
  `annotations`), plus `folderUID` and `ruleGroup`.

### Notifications

A rule notifies nobody until it has a contact point. In Cloud, create an email contact
point and select it **on each Perspectize rule** ("Configure notifications" → "Select
contact point"). Leave the default notification policy alone: Grafana Cloud ships many
built-in rules, and routing the default to email would send their alerts too.

Contact points and recipient addresses stay in Grafana, not in this repo. If you export
a rule over the YAML, remove its `notification_settings` block, because the local stack
has no contact point of that name.

In the Perspectize Grafana Cloud stack, the Prometheus datasource uid is `grafanacloud-prom`,
the folder uid is `perspectize`, and the contact point is `Perspectize email`.

The `perspectize-source-data` group (sweep failed, no successful sweep in 26h) follows the same
rules. Its runbook and alert path are in
[.docs/OBSERVABILITY.md](../../.docs/OBSERVABILITY.md#source-data-sweep).
