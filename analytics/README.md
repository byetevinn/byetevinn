<div align="right">
  <strong>English</strong> · <a href="README.pt-BR.md">Português (BR)</a> · <a href="../README.md">Profile</a>
</div>

# Engineering Analytics — Detailed Report *(Preview)*

## 1. Context

This report summarizes engineering activity, delivery, code volume, personal records over the **collected history** (never presented as full-career records), language distributions, methodology, coverage, and synchronization status. All metrics pass through a fail-closed privacy gate before publication.

## 2. Last 30 Days & Engineering KPIs

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../svg/overview.en.dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../svg/overview.en.light.svg" />
  <img alt="Engineering activity indicators for the last 30 days" src="../svg/overview.en.dark.svg" />
</picture>

## 3. Monthly Evolution

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../svg/monthly.en.dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../svg/monthly.en.light.svg" />
  <img alt="Bar chart of pull requests created and merged per month" src="../svg/monthly.en.dark.svg" />
</picture>

## 4. Annual History, Code Indicators, Consistency, Records & Languages

The detailed analytics SVG consolidates:

- **Activity & Consistency:** official contributions, observed commits, active days, current streak, longest streak, averages per active day and per week.
- **Delivery:** PRs created, authored PRs merged, issues created, authored/maintainer issues closed, reviews submitted, cohort merge rate, median PR cycle time, median issue resolution time.
- **Annual History:** year-by-year totals with partial-year markers.
- **Code (methodology-filtered):** lines added, lines removed, lines modified, net growth, raw volume, adjusted volume, excluded volume.
- **Personal Records (collected history):** deterministic day, month, and year records across commits, PRs created/merged, issues created/closed, lines added/removed/modified, adjusted volume, and longest streak — with occurrence dates, tie counts, and lower-bound (`≥`) markers when coverage is incomplete.
- **Languages:** repository languages by bytes and authored-change languages by modified lines kept strictly separate (never presented as proficiency).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../svg/analytics.en.dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../svg/analytics.en.light.svg" />
  <img alt="Detailed engineering analytics over collected history" src="../svg/analytics.en.dark.svg" />
</picture>

## 5. Methodology, Coverage & Synchronization

- **Methodology:** [docs/data/metrics.md](https://github.com/byetevinn/byetevinn/blob/main/docs/data/metrics.md) · **Privacy:** [docs/security/privacy.md](https://github.com/byetevinn/byetevinn/blob/main/docs/security/privacy.md)
- **Timestamps:** stored in UTC, displayed in `America/Sao_Paulo`.
- **Unavailable / Suppressed vs Zero:** missing coverage or suppressed cells are never rendered as `0`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../svg/status.en.dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="../svg/status.en.light.svg" />
  <img alt="Synchronization status" src="../svg/status.en.dark.svg" />
</picture>

## 6. Navigation

- [Profile (English)](../README.md) · [Perfil (Português BR)](../README.pt-BR.md) · [Analytics (Português BR)](README.pt-BR.md)
