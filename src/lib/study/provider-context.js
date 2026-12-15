const contexts = new WeakMap()

export function setStudyProviderContext(request, context) {
  contexts.set(request, context)
}

export function studyProviderContext(request) {
  return contexts.get(request)
}

