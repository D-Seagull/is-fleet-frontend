"use client";

import { use, useState, Suspense, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { notFound } from "next/navigation";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { fullName } from "@/lib/format";
import {
  ArrowLeft,
  Star,
  User,
  Phone,
  Globe,
  Truck,
  Loader2,
  MessageSquare,
  Check,
  X,
  Pencil,
  MoreHorizontal,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useDriver,
  useDeactivateDriver,
  useActivateDriver,
  useDriverRatings,
  useUpsertDriverRating,
  useUpdateDriver,
  type Language,
} from "@/hooks/use-drivers";
import { toast } from "sonner";
import { apiErrorMessage } from "@/lib/api-error";

// The languages the driver app's UI is translated into (is-driver/lib/i18n.ts).
const DRIVER_APP_LANGUAGES: Language[] = ["UK", "EN", "PL", "LT", "RU"];
import { useTrucks } from "@/hooks/use-trucks";
import { useAuthStore } from "@/store/auth";
import { LoginCodeButton } from "./login-code-button";

const PHONE_REGEX = /^\+\d{7,15}$/;

function StarPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (v: number) => void;
}) {
  const [hovered, setHovered] = useState(0);
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onMouseEnter={() => setHovered(n)}
          onMouseLeave={() => setHovered(0)}
          onClick={() => onChange(n)}
          className="focus:outline-none"
        >
          <Star
            className={`h-7 w-7 transition-colors ${
              n <= (hovered || value)
                ? "fill-yellow-500 text-yellow-500"
                : "text-muted-foreground/30"
            }`}
          />
        </button>
      ))}
    </div>
  );
}

function RatingTab({ driverId }: { driverId: string }) {
  const t = useTranslations("drivers.rating");
  const locale = useLocale();
  const user = useAuthStore((s) => s.user);
  const { data, isLoading } = useDriverRatings(driverId);
  const upsert = useUpsertDriverRating(driverId);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const ratings = data?.ratings ?? [];
  const averageRating = data?.averageRating ?? null;
  const ratingCount = data?.ratingCount ?? 0;
  const myExisting = ratings.find((r) => r.ratedBy.id === user?.id);

  async function handleSubmit() {
    if (score === 0) return;
    await upsert.mutateAsync({ score, comment: comment.trim() || undefined, anonymous });
    setScore(0);
    setComment("");
    setAnonymous(false);
    setShowAll(true);
  }

  if (isLoading) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t("overallTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {averageRating !== null ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="text-4xl font-bold">
                  {averageRating.toFixed(1)}
                </span>
                <div className="flex flex-col gap-1">
                  <div className="flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-5 w-5 ${
                          n <= Math.round(averageRating)
                            ? "fill-yellow-500 text-yellow-500"
                            : "text-muted-foreground/20"
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    onClick={() => setShowAll((v) => !v)}
                    className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground transition-colors text-left"
                  >
                    {showAll ? t("hide") : t("showAll", { count: ratingCount })}
                  </button>
                </div>
              </div>

              {showAll && (
                <div className="flex flex-col gap-2 border-t pt-3">
                  {ratings.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-col gap-0.5 rounded-md border bg-muted/30 px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <div className="flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`h-3.5 w-3.5 ${
                                n <= r.score
                                  ? "fill-yellow-500 text-yellow-500"
                                  : "text-muted-foreground/20"
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-sm font-medium">
                          {fullName(r.ratedBy) || t("unknown")}
                        </span>
                        <span className="text-xs text-muted-foreground ml-auto">
                          {new Date(r.createdAt).toLocaleDateString(locale)}
                        </span>
                      </div>
                      {r.comment && (
                        <p className="text-sm text-muted-foreground">
                          &ldquo;{r.comment}&rdquo;
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noRatings")}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            {myExisting ? t("updateTitle") : t("rateTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {myExisting && (
            <div className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
              {t("currentRating", { score: myExisting.score })}
              {myExisting.comment && ` — "${myExisting.comment}"`}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label>{t("scoreLabel")}</Label>
            <StarPicker value={score} onChange={setScore} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rating-comment">{t("commentLabel")}</Label>
            <Textarea
              id="rating-comment"
              placeholder={t("commentPlaceholder")}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="anon"
              checked={anonymous}
              onCheckedChange={(v) => setAnonymous(!!v)}
            />
            <Label htmlFor="anon" className="text-sm font-normal cursor-pointer">
              {t("anonymous")}
            </Label>
          </div>

          <Button
            onClick={handleSubmit}
            disabled={score === 0 || upsert.isPending}
            className="w-fit"
          >
            {upsert.isPending && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {myExisting ? t("update") : t("submit")}
          </Button>
        </CardContent>
      </Card>

    </div>
  );
}

function DriverDetailContent({ id }: { id: string }) {
  const t = useTranslations("drivers.detail");
  const tLangs = useTranslations("common.languages");
  const tCommon = useTranslations("common.actions");
  const tTruckStatus = useTranslations("common.truckStatus");
  const router = useRouter();
  const searchParams = useSearchParams();
  const defaultTab = searchParams.get("tab") ?? "info";

  const user = useAuthStore((s) => s.user);
  const { data: driver, isLoading } = useDriver(id);
  const deactivate = useDeactivateDriver();
  const activate = useActivateDriver();
  const updateDriver = useUpdateDriver(id);
  const { data: trucks } = useTrucks();
  const { data: ratingsData } = useDriverRatings(id);

  // Editable name.
  const serverName = driver ? fullName(driver) || "" : "";
  // Shown as text with a pencil; the input appears only after the click.
  const [name, setName] = useState(serverName);
  const [editingName, setEditingName] = useState(false);
  const [phone, setPhone] = useState("");
  const [phoneDirty, setPhoneDirty] = useState(false);

  useEffect(() => {
    if (driver?.phone) setPhone(driver.phone);
  }, [driver?.phone]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!driver) notFound();

  const isManager = user?.role === "TEAMLEAD" || user?.role === "ADMIN";
  const canToggle = isManager || user?.role === "MANAGER";
  const phoneValid = PHONE_REGEX.test(phone);

  const availableTrucks = (trucks ?? []).filter(
    (t) => t.currentDriverId === null || t.currentDriverId === driver.id,
  );

  function handlePhoneChange(val: string) {
    setPhone(val);
    setPhoneDirty(val !== (driver?.phone ?? ""));
  }

  async function handlePhoneSave() {
    if (!phoneValid) return;
    await updateDriver.mutateAsync({ phone });
    setPhoneDirty(false);
  }

  function handlePhoneCancel() {
    setPhone(driver?.phone ?? "");
    setPhoneDirty(false);
  }

  return (
    <div className="flex flex-col p-4 gap-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/drivers">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex items-center gap-3 flex-1">
          <h1 className="text-2xl font-bold">{fullName(driver) || "—"}</h1>
          <Badge
            variant="outline"
            className={
              driver.isActive
                ? "bg-green-500/10 text-green-600 border-green-500/20"
                : "bg-gray-500/10 text-gray-500 border-gray-500/20"
            }
          >
            {driver.isActive ? t("statusActive") : t("statusInactive")}
          </Badge>
          {driver.averageRating !== null && (
            <div className="flex items-center gap-1 ml-1">
              <Star className="h-4 w-4 fill-yellow-500 text-yellow-500" />
              <span className="text-sm font-medium">
                {driver.averageRating.toFixed(1)}
              </span>
            </div>
          )}
        </div>
        <Button variant="outline" size="sm" className="shrink-0" asChild>
          <Link href={`/chat?userId=${driver.id}`}>
            <MessageSquare className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">{t("chat")}</span>
          </Link>
        </Button>
        {/* Only for the manager of the driver's truck; the button itself shows
            only while the driver is asking for a code (one request, one code)
            and the feature is on — the backend enforces all of it too. */}
        {driver.isActive &&
          user?.id &&
          driver.currentTruck?.managerId === user.id && (
            <LoginCodeButton key={driver.id} driverId={driver.id} />
          )}
        {canToggle && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {driver.isActive ? (
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => deactivate.mutate(driver.id)}
                  disabled={deactivate.isPending}
                >
                  {t("deactivate")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onClick={() => activate.mutate(driver.id)}
                  disabled={activate.isPending}
                >
                  {t("activate")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <Tabs defaultValue={defaultTab} className="w-full">
        <TabsList>
          <TabsTrigger value="info">{t("tabInfo")}</TabsTrigger>
          <TabsTrigger value="rating">
            {t("tabRating")}
            {(ratingsData?.ratingCount ?? 0) > 0 && (
              <span className="ml-1.5 flex items-center gap-1 text-xs">
                <Star className="h-3 w-3 fill-yellow-500 text-yellow-500" />
                {ratingsData?.averageRating?.toFixed(1)}
                <span className="text-muted-foreground">({ratingsData?.ratingCount})</span>
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger
            value="chat"
            onClick={() => router.push(`/chat?userId=${driver.id}`)}
          >
            {t("tabChat")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="info" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("profileTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-6 md:flex-row md:items-start">
                <Avatar className="h-24 w-24">
                  <AvatarImage src={driver.avatar ?? undefined} />
                  <AvatarFallback>
                    <User className="h-12 w-12" />
                  </AvatarFallback>
                </Avatar>

                <div className="flex flex-1 flex-col gap-4">
                  <div className="flex items-center gap-4">
                    {/* Name — pencil opens the input */}
                    {editingName ? (
                      <form
                        className="flex items-center gap-2 max-w-md flex-1"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const trimmed = name.trim();
                          if (!trimmed || updateDriver.isPending) return;
                          if (trimmed === serverName) {
                            setEditingName(false);
                            return;
                          }
                          const parts = trimmed.split(/\s+/);
                          const firstName = parts.shift() ?? "";
                          const lastName = parts.length > 0 ? parts.join(" ") : null;
                          try {
                            await updateDriver.mutateAsync({ firstName, lastName });
                            setEditingName(false);
                          } catch (err) {
                            toast.error(apiErrorMessage(err, t("saveError")));
                          }
                        }}
                      >
                        <Input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditingName(false);
                          }}
                          placeholder={t("namePlaceholder")}
                          className="text-xl font-semibold h-9"
                          autoFocus
                        />
                        <Button
                          type="submit"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0"
                          disabled={updateDriver.isPending || !name.trim()}
                          aria-label={tCommon("save")}
                        >
                          {updateDriver.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4 text-green-600" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0"
                          onClick={() => setEditingName(false)}
                          aria-label={tCommon("cancel")}
                        >
                          <X className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1 min-w-0">
                        <h2 className="text-2xl font-semibold truncate">
                          {serverName || "—"}
                        </h2>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 shrink-0"
                          onClick={() => {
                            setName(serverName);
                            setEditingName(true);
                          }}
                          aria-label={tCommon("edit")}
                        >
                          <Pencil className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </div>
                    )}
                    <Badge
                      variant="outline"
                      className={
                        driver.isActive
                          ? "bg-green-500/10 text-green-600 border-green-500/20"
                          : "bg-gray-500/10 text-gray-500 border-gray-500/20"
                      }
                    >
                      {driver.isActive ? t("statusActive") : t("statusInactive")}
                    </Badge>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    {/* Phone — editable */}
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted shrink-0 mt-0.5">
                        <Phone className="h-5 w-5 text-muted-foreground" />
                      </div>
                      <div className="flex flex-col gap-1 flex-1">
                        <p className="text-sm text-muted-foreground">{t("phoneField")}</p>
                        <div className="flex items-center gap-2">
                          <Input
                            value={phone}
                            onChange={(e) => handlePhoneChange(e.target.value)}
                            placeholder="+48501234567"
                            className={`h-8 text-sm ${
                              phoneDirty && !phoneValid
                                ? "border-destructive focus-visible:ring-destructive"
                                : ""
                            }`}
                          />
                          {phoneDirty && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 shrink-0"
                                onClick={handlePhoneSave}
                                disabled={!phoneValid || updateDriver.isPending}
                              >
                                {updateDriver.isPending ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Check className="h-4 w-4 text-green-600" />
                                )}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 shrink-0"
                                onClick={handlePhoneCancel}
                              >
                                <X className="h-4 w-4 text-muted-foreground" />
                              </Button>
                            </>
                          )}
                        </div>
                        {phoneDirty && !phoneValid && (
                          <p className="text-xs text-destructive">
                            {t("phoneFormatHint")}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Language */}
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted shrink-0">
                        <Globe className="h-5 w-5 text-muted-foreground" />
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">
                          {t("languageField")}
                        </p>
                        {/* The driver app follows this language (live, via
                            profileUpdated) — only offer the ones it is
                            translated into, plus a legacy value if set. */}
                        <Select
                          value={driver.language ?? "EN"}
                          onValueChange={(v) =>
                            updateDriver.mutate(
                              { language: v as Language },
                              {
                                onError: (err) =>
                                  toast.error(apiErrorMessage(err, t("saveError"))),
                              },
                            )
                          }
                          disabled={updateDriver.isPending}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(DRIVER_APP_LANGUAGES.includes(driver.language)
                              ? DRIVER_APP_LANGUAGES
                              : [...DRIVER_APP_LANGUAGES, driver.language]
                            ).map((l) => (
                              <SelectItem key={l} value={l}>
                                {tLangs(l)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Truck — select */}
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted shrink-0 mt-0.5">
                        <Truck className="h-5 w-5 text-muted-foreground" />
                      </div>
                      <div className="flex flex-col gap-1 flex-1">
                        <p className="text-sm text-muted-foreground">
                          {t("assignedTruck")}
                        </p>
                        <Select
                          value={driver.currentTruck?.id ?? "none"}
                          onValueChange={(v) =>
                            updateDriver.mutate({
                              truckId: v === "none" ? null : v,
                            })
                          }
                          disabled={updateDriver.isPending}
                        >
                          <SelectTrigger className="h-8 text-sm">
                            <SelectValue placeholder={t("selectTruck")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">{t("noTruck")}</SelectItem>
                            {availableTrucks.map((t) => (
                              <SelectItem key={t.id} value={t.id}>
                                {t.plate}
                                {t.status !== "AVAILABLE" && (
                                  <span className="ml-1 text-xs text-muted-foreground">
                                    ({tTruckStatus(t.status)})
                                  </span>
                                )}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Rating — read-only inline summary; Activate/Deactivate
                        moved to the header 3-dots menu so this row stays clean. */}
                    <div className="flex items-center gap-3 md:col-span-2">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted shrink-0">
                        <Star className="h-5 w-5 text-muted-foreground" />
                      </div>
                      <div>
                        <p className="text-sm text-muted-foreground">{t("ratingField")}</p>
                        {driver.averageRating !== null ? (
                          <div className="flex items-center gap-1">
                            <Star className="h-4 w-4 fill-yellow-500 text-yellow-500" />
                            <span className="font-medium">
                              {driver.averageRating.toFixed(1)} / 5
                            </span>
                          </div>
                        ) : (
                          <p className="font-medium text-muted-foreground">
                            {t("noRatingsInline")}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rating" className="mt-4">
          <RatingTab driverId={id} />
        </TabsContent>


      </Tabs>
    </div>
  );
}

export default function DriverDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <Suspense>
      <DriverDetailContent id={id} />
    </Suspense>
  );
}
