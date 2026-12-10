CREATE TABLE "industry_amfi_daily_aum" (
	"id" serial PRIMARY KEY NOT NULL,
	"snapshot_date" date NOT NULL,
	"equity_cr" numeric(18, 2) NOT NULL,
	"ehs_cr" numeric(18, 2) NOT NULL,
	"ex_debt_cr" numeric(18, 2) NOT NULL,
	"debt_cr" numeric(18, 2) NOT NULL,
	"total_cr" numeric(18, 2) NOT NULL,
	"nifty500" numeric(18, 4) NOT NULL,
	"segment_month" text NOT NULL,
	"is_anchor" boolean NOT NULL,
	"is_provisional" boolean NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "industry_amfi_month_aum" (
	"id" serial PRIMARY KEY NOT NULL,
	"report_month" text NOT NULL,
	"equity_cr" numeric(18, 2) NOT NULL,
	"hybrid_cr" numeric(18, 2) NOT NULL,
	"solution_oriented_cr" numeric(18, 2) NOT NULL,
	"others_cr" numeric(18, 2) NOT NULL,
	"debt_cr" numeric(18, 2) NOT NULL,
	"liquid_cr" numeric(18, 2) NOT NULL,
	"overnight_cr" numeric(18, 2) NOT NULL,
	"grand_total_cr" numeric(18, 2) NOT NULL,
	"source_url" text NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "industry_amfi_daily_aum_date_idx" ON "industry_amfi_daily_aum" USING btree ("snapshot_date");--> statement-breakpoint
CREATE UNIQUE INDEX "industry_amfi_month_aum_month_idx" ON "industry_amfi_month_aum" USING btree ("report_month");
--> statement-breakpoint
-- Seed: AMFI month-end net AUM by category, Apr 2022 → Oct 2026, from the RTA
-- tracker's data/amfi_anchors.json (rta-live-aum-tracker d7502d0, built by its
-- scripts/build_amfi_anchors.py from these AMFI Monthly Reports; every month
-- adds up to AMFI's Grand Total). Later months come from the daily cron.
INSERT INTO "industry_amfi_month_aum" ("report_month", "equity_cr", "hybrid_cr", "solution_oriented_cr", "others_cr", "debt_cr", "liquid_cr", "overnight_cr", "grand_total_cr", "source_url") VALUES
  ('2022-04', 1374149.89, 485000.89, 29361.93, 527823.70, 1387346.85, 375793.29, 107527.71, 3803683.26, 'https://portal.amfiindia.com/spages/amapr2022repo.xls'),
  ('2022-05', 1338241.47, 482757.04, 28897.81, 528414.39, 1343699.51, 378743.93, 123029.97, 3722010.22, 'https://portal.amfiindia.com/spages/ammay2022repo.xls'),
  ('2022-06', 1292389.52, 470754.24, 28227.06, 521105.89, 1251613.50, 364492.65, 102944.95, 3564090.20, 'https://portal.amfiindia.com/spages/amjun2022repo.xls'),
  ('2022-07', 1422445.55, 485607.50, 30166.77, 571919.25, 1264663.83, 358401.53, 123409.85, 3774802.90, 'https://portal.amfiindia.com/spages/amjul2022repo.xls'),
  ('2022-08', 1484950.12, 490374.22, 31257.48, 604290.04, 1323005.91, 411291.99, 106254.59, 3933877.77, 'https://portal.amfiindia.com/spages/amaug2022repo.xls'),
  ('2022-09', 1470742.69, 481748.21, 31023.09, 598655.10, 1260181.64, 352213.14, 141319.78, 3842350.73, 'https://portal.amfiindia.com/spages/amsep2022repo.xls'),
  ('2022-10', 1529344.41, 490687.78, 31937.17, 634974.16, 1263379.76, 373212.25, 134583.00, 3950323.28, 'https://portal.amfiindia.com/spages/amoct2022repo.xls'),
  ('2022-11', 1565101.91, 493800.37, 32684.18, 666948.75, 1279025.59, 409715.00, 103324.44, 4037560.81, 'https://portal.amfiindia.com/spages/amnov2022repo.xls'),
  ('2022-12', 1531893.55, 491075.67, 32243.25, 668395.54, 1265127.36, 398344.68, 102637.18, 3988735.37, 'https://portal.amfiindia.com/spages/amdec2022repo.xls'),
  ('2023-01', 1512952.12, 490619.45, 31945.72, 664813.79, 1262074.43, 395699.87, 99542.47, 3962405.52, 'https://portal.amfiindia.com/spages/amjan2023repo.xls'),
  ('2023-02', 1508342.19, 487415.00, 31980.60, 663882.87, 1254636.28, 386489.73, 103090.56, 3946256.95, 'https://portal.amfiindia.com/spages/amfeb2023repo.xls'),
  ('2023-03', 1523282.20, 478916.83, 32333.53, 697522.48, 1209975.64, 332498.15, 95625.58, 3942030.68, 'https://portal.amfiindia.com/spages/ammar2023repo.xls'),
  ('2023-04', 1589149.40, 494305.19, 33548.37, 718842.76, 1325975.90, 397785.67, 102344.65, 4161821.62, 'https://portal.amfiindia.com/spages/amapr2023repo.xls'),
  ('2023-05', 1661021.84, 509678.25, 34826.12, 740417.86, 1374524.28, 442875.10, 81980.67, 4320468.34, 'https://portal.amfiindia.com/spages/ammay2023repo.xls'),
  ('2023-06', 1747576.66, 525505.46, 36087.09, 760549.81, 1369468.18, 419555.58, 89223.42, 4439187.20, 'https://portal.amfiindia.com/spages/amjun2023repo.xls'),
  ('2023-07', 1828807.51, 550996.61, 37464.29, 781143.56, 1439152.68, 474197.60, 79007.97, 4637564.66, 'https://portal.amfiindia.com/spages/amjul2023repo.xls'),
  ('2023-08', 1864033.52, 561222.30, 37791.59, 775040.58, 1425392.19, 450016.90, 82759.91, 4663480.18, 'https://portal.amfiindia.com/spages/amaug2023repo.xls'),
  ('2023-09', 1912017.24, 587782.68, 38326.33, 790567.82, 1329061.14, 378356.39, 82048.34, 4657755.22, 'https://portal.amfiindia.com/spages/amsep2023repo.xls'),
  ('2023-10', 1883228.22, 587818.65, 37935.99, 784681.43, 1378023.61, 413784.73, 79191.61, 4671687.90, 'https://portal.amfiindia.com/spages/amoct2023repo.xls'),
  ('2023-11', 2037421.64, 623808.81, 40090.63, 822934.00, 1380737.32, 415620.26, 79291.30, 4904992.39, 'https://portal.amfiindia.com/spages/amnov2023repo.xls'),
  ('2023-12', 2183650.68, 661425.95, 42427.44, 874072.02, 1316324.26, 378569.77, 75030.68, 5077900.36, 'https://portal.amfiindia.com/spages/amdec2023repo.xls'),
  ('2024-01', 2254551.93, 690568.74, 43226.29, 883591.32, 1402062.42, 430866.24, 84592.68, 5274000.70, 'https://portal.amfiindia.com/spages/amjan2024repo.xls'),
  ('2024-02', 2316488.29, 710377.14, 43775.88, 908084.01, 1475488.82, 517403.72, 67724.65, 5454214.13, 'https://portal.amfiindia.com/spages/amfeb2024repo.xls'),
  ('2024-03', 2353037.22, 722722.09, 44247.03, 934594.62, 1285593.69, 363509.69, 61313.51, 5340194.64, 'https://portal.amfiindia.com/spages/ammar2024repo.xls'),
  ('2024-04', 2478534.59, 757648.51, 46041.69, 962484.13, 1481189.06, 469040.53, 83006.99, 5725897.98, 'https://portal.amfiindia.com/spages/amapr2024repo.xls'),
  ('2024-05', 2543982.95, 782336.21, 47107.76, 983756.12, 1533977.45, 497847.25, 90160.03, 5891160.48, 'https://portal.amfiindia.com/spages/ammay2024repo.xls'),
  ('2024-06', 2772493.77, 809769.76, 49961.84, 1048310.06, 1435046.49, 420256.20, 65516.91, 6115581.92, 'https://portal.amfiindia.com/spages/amjun2024repo.xls'),
  ('2024-07', 2938612.90, 844780.58, 51990.20, 1095084.15, 1566185.31, 493493.47, 70482.15, 6496653.14, 'https://portal.amfiindia.com/spages/amjul2024repo.xls'),
  ('2024-08', 3013743.85, 861065.69, 52784.96, 1120895.36, 1621815.28, 510165.37, 86100.26, 6670305.14, 'https://portal.amfiindia.com/spages/amaug2024repo.xls'),
  ('2024-09', 3115259.84, 874898.96, 53938.73, 1145653.92, 1519507.79, 440332.54, 67274.59, 6709259.24, 'https://portal.amfiindia.com/spages/amsep2024repo.xls'),
  ('2024-10', 2993733.89, 872668.20, 52208.52, 1121086.78, 1685917.23, 527290.58, 93589.84, 6725614.61, 'https://portal.amfiindia.com/spages/amoct2024repo.xls'),
  ('2024-11', 3040367.82, 877140.75, 52711.91, 1129895.61, 1707985.07, 528550.68, 95971.02, 6808101.16, 'https://portal.amfiindia.com/spages/amnov2024repo.xls'),
  ('2024-12', 3061920.96, 876535.72, 52856.07, 1111660.78, 1590058.58, 464671.53, 74181.93, 6693032.12, 'https://portal.amfiindia.com/spages/amdec2024repo.xls'),
  ('2025-01', 2951014.36, 875321.23, 51259.49, 1118927.68, 1728926.92, 559392.70, 93682.26, 6725449.67, 'https://portal.amfiindia.com/spages/amjan2025repo.xls'),
  ('2025-02', 2743618.34, 852075.80, 48417.89, 1078620.41, 1730761.41, 567506.10, 91908.70, 6453493.85, 'https://portal.amfiindia.com/spages/amfeb2025repo.xls'),
  ('2025-03', 2949340.46, 883443.51, 51182.01, 1146946.11, 1543375.12, 437773.94, 62458.43, 6574287.20, 'https://portal.amfiindia.com/spages/ammar2025repo.xls'),
  ('2025-04', 3061807.17, 914821.32, 52682.31, 1191584.92, 1778942.22, 559824.18, 86833.82, 6999837.94, 'https://portal.amfiindia.com/spages/amapr2025repo.xls'),
  ('2025-05', 3209647.98, 955362.29, 54530.83, 1224244.42, 1775825.17, 522714.52, 79184.26, 7219610.69, 'https://portal.amfiindia.com/spages/ammay2025repo.xls'),
  ('2025-06', 3351248.12, 992008.59, 56147.82, 1261729.63, 1779536.68, 499856.82, 71480.93, 7440670.84, 'https://portal.amfiindia.com/spages/amjun2025repo.xls'),
  ('2025-07', 3332057.35, 1003306.53, 55554.15, 1248033.62, 1897019.03, 542224.72, 80835.24, 7535970.68, 'https://portal.amfiindia.com/spages/amjul2025repo.xls'),
  ('2025-08', 3312763.76, 1008076.78, 54983.01, 1250290.55, 1892588.40, 531546.83, 86296.88, 7518702.50, 'https://portal.amfiindia.com/spages/amaug2025repo.xls'),
  ('2025-09', 3372545.79, 1032911.16, 55782.20, 1299141.11, 1800929.03, 467363.81, 91096.03, 7561309.29, 'https://portal.amfiindia.com/spages/amsep2025repo.xls'),
  ('2025-10', 3521096.10, 1069776.57, 57725.57, 1366685.57, 1972656.13, 559686.58, 115714.42, 7987939.94, 'https://portal.amfiindia.com/spages/amoct2025repo.xls'),
  ('2025-11', 3570190.46, 1087818.47, 58510.82, 1407468.37, 1956381.40, 548393.27, 78584.32, 8080369.52, 'https://portal.amfiindia.com/spages/amnov2025repo.xls'),
  ('2025-12', 3576886.41, 1100421.73, 58454.67, 1456806.28, 1830809.90, 503143.33, 79367.83, 8023378.99, 'https://portal.amfiindia.com/spages/amdec2025repo.xls'),
  ('2026-01', 3490973.85, 1100666.73, 57274.17, 1541350.31, 1911040.52, 536753.21, 126200.25, 8101305.58, 'https://portal.amfiindia.com/spages/amjan2026repo.xls'),
  ('2026-02', 3543629.86, 1113099.14, 57663.49, 1523696.77, 1964867.09, 598920.02, 112665.90, 8202956.35, 'https://portal.amfiindia.com/spages/amfeb2026repo.xls'),
  ('2026-03', 3201256.51, 1034773.80, 52925.13, 1411714.66, 1672706.88, 466498.11, 73020.69, 7373376.98, 'https://portal.amfiindia.com/spages/ammar2026repo.xls'),
  ('2026-04', 3578269.65, 1105987.37, 57615.48, 1519541.61, 1930973.58, 635970.69, 104919.86, 8192387.69, 'https://portal.amfiindia.com/spages/amapr2026repo.xls'),
  ('2026-05', 3617598.86, 1115645.34, 57816.45, 1526510.74, 1840770.26, 609456.75, 89939.73, 8158341.65, 'https://portal.amfiindia.com/spages/ammay2026repo.xls'),
  ('2026-06', 3737681.57, 1143733.96, 59680.03, 1530489.54, 1750894.94, 571393.27, 79916.92, 8222480.04, 'https://portal.amfiindia.com/spages/amjun2026repo.xls'),
  ('2026-07', 3840243.12, 1167550.84, 60873.19, 1561082.63, 1945906.74, 694140.42, 120911.58, 8575656.52, 'https://portal.amfiindia.com/spages/amjul2026repo.xls'),
  ('2026-08', 3925187.09, 1185966.17, 61461.40, 1590280.07, 1944993.01, 718025.62, 90797.87, 8707887.74, 'https://portal.amfiindia.com/spages/amaug2026repo.xls'),
  ('2026-09', 3758087.98, 1152157.71, 59498.42, 1519246.33, 1775126.18, 625847.01, 84032.57, 8264116.63, 'https://portal.amfiindia.com/spages/amsep2026repo.xls'),
  ('2026-10', 3718349.94, 1148634.30, 54702.95, 1524359.50, 1892811.37, 699869.83, 139547.39, 8338858.06, 'https://portal.amfiindia.com/spages/amoct2026repo.xls')
ON CONFLICT ("report_month") DO NOTHING;
