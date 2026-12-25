import { useRoute } from "wouter";
import { AccountList } from "./list";
import { AccountPage } from "./one";

export default function AccountsPage() {
  const [one] = useRoute("/accounts/one");
  return one ? <AccountPage /> : <AccountList />;
}
