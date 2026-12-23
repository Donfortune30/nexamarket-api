-- Keep the immutable ledger trigger independent of caller-controlled search_path.
ALTER FUNCTION public.prevent_vendor_ledger_mutation()
  SET search_path = '';
