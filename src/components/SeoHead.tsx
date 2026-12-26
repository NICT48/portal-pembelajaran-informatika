import { useEffect } from 'react'
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_URL } from '../lib/seoData'

export type SeoHeadProps = {
  title?: string
  description?: string
  canonical?: string
  robots?: string
}

function upsertMeta(name: string, content: string) {
  let tag = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute('name', name)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

function upsertCanonical(href: string) {
  let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!link) {
    link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    document.head.appendChild(link)
  }
  link.setAttribute('href', href)
}

/**
 * Mengelola metadata dokumen (title, description, canonical, robots) secara dinamis
 * untuk membedakan halaman publik (index, follow) dan area privat pasca-login (noindex, nofollow).
 */
export default function SeoHead({
  title = DEFAULT_TITLE,
  description = DEFAULT_DESCRIPTION,
  canonical = SITE_URL,
  robots = 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
}: SeoHeadProps) {
  useEffect(() => {
    document.title = title
    upsertMeta('description', description)
    upsertMeta('robots', robots)
    upsertCanonical(canonical)
  }, [title, description, canonical, robots])

  return null
}
