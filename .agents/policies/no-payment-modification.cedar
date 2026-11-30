@id("allow-default")
permit(principal, action, resource);

@id("no-payment-modification")
forbid(principal, action == Action::"modify", resource)
when { resource.tags.contains("payment") };
