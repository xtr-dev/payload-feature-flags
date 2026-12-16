# Rollouts and variants

This example continues with the `new-checkout` flag from the quick start. It gives 20% of users a new checkout and splits those users evenly over two layouts of it, `two-step` and `one-page`. Everyone else keeps the current checkout.

1. In the admin panel, open the `new-checkout` flag and tick **Enabled**. The form shows **Rollout Percentage** and **Variants** only while **Enabled** is ticked. Set **Rollout Percentage** to `20`.
2. Under **Variants**, add `two-step` with weight `50` and `one-page` with weight `50`, and save. Weights are percentages and may total at most 100.

   <p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-feature-flags/main/.github/assets/screenshots/flag-edit-rollout-variants.png" width="820" alt="The edit form of the new-checkout flag: Enabled ticked, Rollout Percentage set to 20, and two variants, two-step and one-page, each with weight 50."></p>

3. Give anonymous visitors an ID, because the plugin does not create one. Set a cookie in `proxy.ts`, next to your `app` directory (`middleware.ts` and `export function middleware` before Next.js 16):

   ```typescript
   import { type NextRequest, NextResponse } from 'next/server'

   // Run on the pages that evaluate flags for anonymous visitors. Without a
   // matcher the proxy runs on every request, /admin and /api included.
   export const config = { matcher: ['/checkout'] }

   export function proxy(request: NextRequest) {
     if (request.cookies.has('visitor-id')) return NextResponse.next()

     const visitorId = crypto.randomUUID()
     request.cookies.set('visitor-id', visitorId) // lets the page read it on this first request
     const response = NextResponse.next({ request })
     response.cookies.set('visitor-id', visitorId, { httpOnly: true, maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
     return response
   }
   ```

4. Evaluate the flag for the current user in `app/checkout/page.tsx`:

   ```tsx
   import config from '@payload-config'
   import { cookies, headers } from 'next/headers'
   import { getPayload } from 'payload'
   import { getUserVariant, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

   // Your own components: the current checkout and the two new layouts.
   import { Checkout, OnePageCheckout, TwoStepCheckout } from './components'

   export default async function CheckoutPage() {
     const payload = await getPayload({ config })

     // A logged-in Payload user, or else the visitor cookie from step 3.
     const { user } = await payload.auth({ headers: await headers() })
     const visitorId = (await cookies()).get('visitor-id')?.value
     // The collection prefix keeps the IDs of different auth collections apart.
     const userId = user ? `${user.collection}:${user.id}` : visitorId

     // isFeatureEnabled would be true for everyone here: it ignores the 20%.
     if (!userId || !(await isUserInRollout('new-checkout', userId, payload))) return <Checkout />

     const variant = await getUserVariant('new-checkout', userId, payload)
     return variant === 'one-page' ? <OnePageCheckout /> : <TwoStepCheckout />
   }
   ```

About one visitor in five gets one of the new layouts. `getUserVariant` does not look at the percentage, which is why the page checks `isUserInRollout` first. Raising the percentage keeps the users who were already in.

The result belongs to the ID, so a visitor keeps the same layout for as long as their ID stays the same. On this page the ID changes from the cookie value to the user ID when a visitor logs in, and their rollout result and layout can change with it. To keep one result across login, use the cookie value as `userId` for everyone, logged in or not.
