# Admin dashboard

The dashboard is the plugin's own admin page. It shows the flags in one table with search (name, description, tags), sorting, and inline editing of `enabled` and `rolloutPercentage`. Each name links to Payload's edit form for that flag. It is available in two places:

- At `/admin/feature-flags-overview`, next to Payload's standard list view. The page sits inside the admin panel like Payload's own pages, with the navigation, the header and a breadcrumb, and with a custom `Nav`, `header` or `actions` component if your config sets one. The admin navigation has no link to this page, so open the URL directly or link to it yourself. The path follows Payload's `routes.admin` setting and does not change with the collection slug.
- As the collection's list view, replacing the standard one, when you set `enableCustomListView: true`. The **Feature Flags** link in the admin navigation then opens the dashboard. The table has no button for creating a flag. Create flags at `/admin/collections/feature-flags/create`.

Ticking or unticking **Enabled** saves at once.

A number typed into **Rollout %** is saved when you press Enter or leave the field, and Escape puts the stored number back. The field takes a whole number from 0 to 100.

Any other text, such as 150 or 12.5, is not saved: the flag keeps its percentage and a message under the field says so. An emptied field is not saved either and shows the stored number again. A flag without a percentage shows 100, which has the same effect. If a save fails, the dashboard shows the error and the field goes back to the stored number.

The dashboard needs a logged-in user with `read` access to the collection, and editing needs `update` access. For a user without `update` access the checkboxes and the **Rollout %** fields are disabled, and a line above the table reads "Your account can view feature flags but cannot change them." If your admin panel already shows such users a notice of its own, leave the line out with `enableReadOnlyNotice: false`.

Payload does not redirect a logged-out visitor of `/admin/feature-flags-overview` to the login, so that visitor gets a notice with a link to the login page, without the navigation.

The server reads the list as the logged-in user, under the collection's access rules, and the page contains no flag data beyond that list. If your `read` rule returns a query, for example the flags of the user's team, the user gets the flags that query matches. Fields that field-level `read` access hides from the user are left out. **Refresh** loads the same list again over the REST API.

The `update` rule is applied per flag. If it returns a query, the **Enabled** checkbox and the **Rollout %** field are enabled only on the listed flags that the query matches, and disabled on the others.

A flag that appears after **Refresh** and was not in the list when the page loaded gets enabled fields. Saving such a flag outside the query fails with an access error.

The dashboard lists the flags in name order. The totals under the table count the listed flags: "Rolling out" counts enabled flags with a rollout below 100, and "A/B Tests" counts flags with at least one variant.
