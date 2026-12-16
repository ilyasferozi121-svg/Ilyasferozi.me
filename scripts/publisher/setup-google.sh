#!/usr/bin/env bash
# Run in Google Cloud Shell signed in to the owner of this dedicated Firebase project.
# This creates no permanent service account keys or billing configuration.
set -euo pipefail
project=my-website-86ff5
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ "$number" =~ ^[0-9]+$ ]] || exit 1
service=desk-publisher@$project.iam.gserviceaccount.com
pool=editorial-publishing
provider=github-actions
repo=ilyasferozi121-svg/Ilyasferozi.me
id=1455316704
resources="projects/$number/locations/global/workloadIdentityPools/$pool"
condition="assertion.repository_id == '$id' && assertion.repository_owner_id == '231227306' && assertion.ref == 'refs/heads/main' && assertion.workflow_ref == '$repo/.github/workflows/publish.yml@refs/heads/main' && assertion.event_name in ['schedule','workflow_dispatch']"

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com firestore.googleapis.com --project="$project"
if ! gcloud iam service-accounts describe "$service" --project="$project" >/dev/null 2>&1; then
  gcloud iam service-accounts create desk-publisher --display-name='Website publisher' --project="$project"
fi
if ! gcloud iam workload-identity-pools describe "$pool" --project="$project" --location=global >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$pool" --project="$project" --location=global
fi
flags=("--project=$project" --location=global "--workload-identity-pool=$pool")
if gcloud iam workload-identity-pools providers describe "$provider" "${flags[@]}" >/dev/null 2>&1; then
  mode=update-oidc
else
  mode=create-oidc
fi
gcloud iam workload-identity-pools providers "$mode" "$provider" "${flags[@]}" \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition="$condition"
gcloud iam service-accounts add-iam-policy-binding "$service" --project="$project" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/$resources/attribute.repository_id/$id" >/dev/null
gcloud projects add-iam-policy-binding "$project" --condition=None \
  --member="serviceAccount:$service" --role=roles/datastore.user >/dev/null
printf '\nGitHub Actions repository variable\nDESK_PROVIDER=%s/providers/%s\n' "$resources" "$provider"
