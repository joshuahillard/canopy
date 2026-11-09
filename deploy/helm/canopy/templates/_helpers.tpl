{{- define "canopy.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "canopy.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $n := default .Chart.Name .Values.nameOverride -}}
{{- if contains $n .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $n | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "canopy.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
app.kubernetes.io/name: {{ include "canopy.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{/* Pass a dict: root, component */}}
{{- define "canopy.selectorLabels" -}}
app.kubernetes.io/name: {{ include "canopy.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "canopy.image" -}}
{{- printf "%s:%s" .Values.image.repository (default .Chart.AppVersion .Values.image.tag) -}}
{{- end -}}

{{- define "canopy.sandboxNamespace" -}}
{{- default .Release.Namespace .Values.sandbox.namespace -}}
{{- end -}}

{{- define "canopy.sandboxServiceAccount" -}}
{{- printf "%s-sandbox" (include "canopy.fullname" .) -}}
{{- end -}}

{{/* Pass a dict: root, agent */}}
{{- define "canopy.agentImage" -}}
{{- $a := index .root.Values.agents .agent -}}
{{- $repo := default .root.Values.sandbox.image.repository $a.image.repository -}}
{{- $tag := default (default .root.Chart.AppVersion .root.Values.sandbox.image.tag) $a.image.tag -}}
{{- printf "%s:%s" $repo $tag -}}
{{- end -}}

{{- define "canopy.teamJson" -}}
{{- $root := . -}}
{{- $agents := dict -}}
{{- range $name := list "claude" "codex" "cursor" -}}
{{- $a := index $root.Values.agents $name -}}
{{- $_ := set $agents $name (dict "enabled" $a.enabled "image" (include "canopy.agentImage" (dict "root" $root "agent" $name)) "command" $a.command "credentialsSecret" $a.credentials.existingSecret "egressPort" $a.egress.port "permissionMode" $a.permissionMode "model" ($a.model | default "")) -}}
{{- end -}}
{{- $s := .Values.sandbox -}}
{{- $cfg := dict
  "publicUrl" .Values.publicUrl
  "oidc" (dict "issuer" .Values.oidc.issuer "clientId" .Values.oidc.clientId "scopes" .Values.oidc.scopes "groupsClaim" .Values.oidc.groupsClaim)
  "auth" (dict "roleMap" .Values.auth.roleMap "noGroupFallback" .Values.auth.noGroupFallback "sessionHours" .Values.auth.sessionHours "groupsRefreshMinutes" .Values.auth.groupsRefreshMinutes)
  "agents" $agents
  "sandbox" (dict "namespace" (include "canopy.sandboxNamespace" .) "serviceAccount" (include "canopy.sandboxServiceAccount" .) "runAsUser" $s.runAsUser "readOnlyRootFilesystem" $s.readOnlyRootFilesystem "resources" $s.resources "workspaceSizeLimit" $s.workspaceSizeLimit "maxSessionMinutes" $s.maxSessionMinutes "maxSessionsPerUser" $s.maxSessionsPerUser "runtimeClassName" $s.runtimeClassName "nodeSelector" $s.nodeSelector "tolerations" $s.tolerations "imagePullSecrets" .Values.imagePullSecrets "proxyHost" (printf "%s-egress.%s.svc.cluster.local" (include "canopy.fullname" .) .Release.Namespace) "runnerPort" $s.runnerPort "podLabels" (dict "app.kubernetes.io/instance" .Release.Name))
  "audit" (dict "retentionDays" .Values.audit.retentionDays "includePromptText" .Values.audit.includePromptText)
  "events" (dict "retentionDays" .Values.events.retentionDays) -}}
{{- $cfg | toPrettyJson -}}
{{- end -}}

{{- define "canopy.egressJson" -}}
{{- $root := . -}}
{{- $l := list -}}
{{- range $name := list "claude" "codex" "cursor" -}}
{{- $a := index $root.Values.agents $name -}}
{{- if $a.enabled -}}
{{- $l = append $l (dict "agent" $name "port" $a.egress.port "allowHosts" $a.egress.allowHosts "allowPrivateHosts" ($a.egress.allowPrivateHosts | default list) "allowPorts" $a.egress.allowPorts) -}}
{{- end -}}
{{- end -}}
{{- dict "listeners" $l | toPrettyJson -}}
{{- end -}}

{{- define "canopy.configChecksum" -}}
{{- printf "%s%s" (include "canopy.teamJson" .) (include "canopy.egressJson" .) | sha256sum -}}
{{- end -}}

{{/* Names of enabled agents, comma separated */}}
{{- define "canopy.enabledAgents" -}}
{{- $root := . -}}
{{- $l := list -}}
{{- range $name := list "claude" "codex" "cursor" -}}
{{- if (index $root.Values.agents $name).enabled -}}{{- $l = append $l $name -}}{{- end -}}
{{- end -}}
{{- join "," $l -}}
{{- end -}}

{{- define "canopy.otelResourceAttributes" -}}
{{- $l := list "k8s.namespace.name=$(POD_NAMESPACE)" (printf "service.version=%s" .Chart.AppVersion) -}}
{{- range $k, $v := .Values.otel.resourceAttributes -}}
{{- $l = append $l (printf "%s=%s" $k $v) -}}
{{- end -}}
{{- join "," $l -}}
{{- end -}}

{{- define "canopy.securityContext" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: [ALL]
{{- end -}}

{{- define "canopy.podSecurityContext" -}}
runAsNonRoot: true
runAsUser: 10001
runAsGroup: 10001
fsGroup: 10001
seccompProfile:
  type: RuntimeDefault
{{- end -}}
